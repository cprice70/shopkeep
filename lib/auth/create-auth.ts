import { passkey } from "@better-auth/passkey";
import { createId } from "@paralleldrive/cuid2";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization, twoFactor } from "better-auth/plugins";
import { and, asc, eq, like, ne } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/drizzle/schema";
import {
  invitationEmail,
  passwordResetEmail,
  secondStepTurnedOffEmail,
  verificationEmail,
  type EmailMessage,
  type EmailTransport,
} from "@/lib/email";
import { MAX_PASSKEY_NAME, cleanPasskeyName } from "@/lib/passkey-support";
import { ac, isRoleName, roles } from "./permissions";
import { OWNER_CANNOT_TURN_OFF, SECOND_STEP_REQUIRED } from "./second-step";

export type Database = PostgresJsDatabase<typeof schema>;

export interface CreateAuthOptions {
  db: Database;
  baseURL: string;
  secret: string;
  /** Extra origins allowed to call auth endpoints, such as Vercel preview URLs. */
  trustedOrigins?: string[];
  email: EmailTransport;
  /**
   * Runs email sends without making the response wait (so timing can't reveal
   * whether an account exists). In production this is Vercel's waitUntil.
   */
  background: (task: Promise<unknown>) => void;
  /** Better Auth only enables rate limiting in production by default; tests opt in. */
  rateLimitEnabled: boolean;
  /** When true, owners can't turn their authenticator app off. See lib/auth/second-step.ts. */
  requireOwnerSecondStep: boolean;
  /** Framework plugins such as nextCookies(); appended last as Better Auth requires. */
  plugins?: BetterAuthPlugin[];
}

export const INVITATION_TTL_DAYS = 7;

/**
 * How recently someone must have signed in to add or remove a passkey. Without
 * it, a stolen session could add its own passkey and keep a permanent way in.
 */
export const PASSKEY_FRESH_SECONDS = 15 * 60;

/** Starting to add, finishing adding, and removing a passkey. Renaming is not included. */
const PASSKEY_FRESH_PATHS = new Set([
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
]);

export function acceptInvitationUrl(baseURL: string, invitationId: string): string {
  return new URL(`/accept-invitation/${invitationId}`, baseURL).toString();
}

/**
 * members.role and invitations.role are a Postgres enum. Better Auth would
 * otherwise accept its built-in role names and fail at the database.
 */
function assertKnownRole(role: string | string[]): void {
  const values = Array.isArray(role) ? role : [role];
  if (values.length === 0 || !values.every(isRoleName)) {
    throw new APIError("BAD_REQUEST", { message: "Role must be owner or staff" });
  }
}

/** What an owner who still has to set the authenticator app up may call: setting it up, and leaving. */
const ALLOWED_BEFORE_SETUP = (path: string) =>
  path.startsWith("/two-factor/") || path === "/sign-out" || path === "/get-session";

/** Paths the owner rule never needs a session lookup for. */
const OPEN_WITHOUT_SESSION_CHECK = (path: string) =>
  ALLOWED_BEFORE_SETUP(path) && path !== "/two-factor/disable";

/** Whether the request arrived from a browser that was already signed in. */
function cameWithSession(headers: Headers | undefined): boolean {
  const cookie = headers?.get("cookie") ?? "";
  // A browser part-way through sign-in carries the waiting-for-code cookie; a
  // leftover session cookie beside it doesn't make that request a setup.
  return /session_token=/.test(cookie) && !/two_factor=/.test(cookie);
}

export function createAuth(options: CreateAuthOptions) {
  const { db } = options;

  async function isOwner(userId: string): Promise<boolean> {
    const [ownership] = await db
      .select({ id: schema.members.id })
      .from(schema.members)
      .where(and(eq(schema.members.userId, userId), eq(schema.members.role, "owner")))
      .limit(1);
    return Boolean(ownership);
  }

  /** "Trust this device" is a verification record holding the user's id. */
  async function forgetTrustedDevices(userId: string): Promise<void> {
    await db
      .delete(schema.verifications)
      .where(and(eq(schema.verifications.value, userId), like(schema.verifications.identifier, "trust-device-%")));
  }

  // Better Auth only logs errors thrown from email callbacks; log ours with context.
  const send = (message: EmailMessage) =>
    options.background(
      options.email.send(message).catch((error: unknown) => {
        console.error(`Failed to send "${message.subject}" to ${message.to}:`, error);
      })
    );

  return betterAuth({
    appName: "ShopKeep",
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: options.trustedOrigins,
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        users: schema.users,
        sessions: schema.sessions,
        accounts: schema.accounts,
        verifications: schema.verifications,
        organizations: schema.organizations,
        members: schema.members,
        invitations: schema.invitations,
        rateLimits: schema.rateLimits,
        passkeys: schema.passkeys,
        twoFactors: schema.twoFactors,
      },
    }),
    user: { modelName: "users" },
    session: { modelName: "sessions" },
    account: { modelName: "accounts" },
    verification: { modelName: "verifications" },
    advanced: {
      database: { generateId: () => createId() },
      // Without a resolvable client IP, production rate limiting shares one bucket per path,
      // so one attacker could lock everyone out. Vercel sets x-vercel-forwarded-for.
      ipAddress: { ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"] },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The browser form enforces the name limit; this covers direct API calls.
        const name =
          ctx.path === "/passkey/update-passkey"
            ? ctx.body?.name
            : ctx.path === "/passkey/generate-register-options"
              ? ctx.query?.name
              : undefined;
        if (name !== undefined && cleanPasskeyName(String(name)) === null) {
          throw new APIError("BAD_REQUEST", {
            message: `Passkey name must be 1 to ${MAX_PASSKEY_NAME} characters`,
            code: "INVALID_PASSKEY_NAME",
          });
        }

        const needsSession =
          PASSKEY_FRESH_PATHS.has(ctx.path) || (options.requireOwnerSecondStep && !OPEN_WITHOUT_SESSION_CHECK(ctx.path));
        if (!needsSession) return;
        const session = await getSessionFromCtx(ctx);
        // No session: let the endpoint answer 401 itself.
        if (!session) return;

        if (options.requireOwnerSecondStep) {
          const secondStepOn = (session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled === true;

          // The same block the app's own guards apply (lib/auth/membership.ts), for
          // Better Auth's endpoints: an owner who hasn't set the authenticator app
          // up may only set it up. Otherwise a stolen password could still invite a
          // second owner, read the team, or add a passkey that skips the code for good.
          if (!secondStepOn && !ALLOWED_BEFORE_SETUP(ctx.path) && (await isOwner(session.user.id))) {
            throw new APIError("FORBIDDEN", {
              message: "Set up your authenticator app to continue.",
              code: SECOND_STEP_REQUIRED,
            });
          }

          if (ctx.path === "/two-factor/disable" && (await isOwner(session.user.id))) {
            throw new APIError("FORBIDDEN", {
              message: "Owners must keep the authenticator app on",
              code: OWNER_CANNOT_TURN_OFF,
            });
          }
        }

        // Scoped here rather than through session.freshAge, which would apply the
        // same 15 minutes to every Better Auth endpoint that asks for a fresh session.
        if (!PASSKEY_FRESH_PATHS.has(ctx.path)) return;
        const age = Date.now() - new Date(session.session.createdAt).getTime();
        if (age >= PASSKEY_FRESH_SECONDS * 1000) {
          throw new APIError("FORBIDDEN", { message: "Session is not fresh", code: "SESSION_NOT_FRESH" });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.context.returned instanceof Error) return;

        if (ctx.path === "/two-factor/disable") {
          const session = ctx.context.session ?? (await getSessionFromCtx(ctx));
          if (!session) return;
          // A browser trusted under the old setup must not skip the code under a new one.
          await forgetTrustedDevices(session.user.id);
          // Tell the person when their account gets easier to break into, in case it wasn't them.
          send(
            secondStepTurnedOffEmail({
              to: session.user.email,
              name: session.user.name,
              accountUrl: new URL("/dashboard/account", options.baseURL).toString(),
              at: new Date(),
            })
          );
          return;
        }

        // The first accepted code turns the authenticator app on. That request comes
        // from a signed-in browser; a code entered at sign-in does not. Whoever else is
        // signed in got there with the password alone, so they are signed out: turning
        // this on must not leave an intruder's session standing.
        if (ctx.path === "/two-factor/verify-totp" && cameWithSession(ctx.headers)) {
          const current = ctx.context.newSession ?? ctx.context.session;
          if (!current) return;
          await db
            .delete(schema.sessions)
            .where(and(eq(schema.sessions.userId, current.user.id), ne(schema.sessions.id, current.session.id)));
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      // A reset by email doesn't go through the account update hook below.
      onPasswordReset: async ({ user }) => {
        await forgetTrustedDevices(user.id);
      },
      sendResetPassword: async ({ user, url }) => {
        send(passwordResetEmail({ to: user.email, name: user.name, url }));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        send(verificationEmail({ to: user.email, name: user.name, url }));
      },
    },
    rateLimit: {
      enabled: options.rateLimitEnabled,
      storage: "database",
      modelName: "rateLimits",
      window: 10,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
        "/request-password-reset": { window: 60, max: 3 },
        "/send-verification-email": { window: 60, max: 3 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
        "/two-factor/enable": { window: 60, max: 5 },
        // These check the password, so they get the sign-in limit, not the general one.
        "/two-factor/disable": { window: 60, max: 5 },
        "/two-factor/generate-backup-codes": { window: 60, max: 5 },
        "/two-factor/get-totp-uri": { window: 60, max: 5 },
      },
    },
    databaseHooks: {
      account: {
        update: {
          // The password lives on the credential account, so this runs when it is
          // changed or reset. A browser trusted under the old password must be asked
          // for a code again: otherwise the inbox plus a once-trusted browser is enough.
          after: async (account) => {
            if (account.userId && account.providerId === "credential") await forgetTrustedDevices(account.userId);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [membership] = await db
              .select({ organizationId: schema.members.organizationId })
              .from(schema.members)
              .where(eq(schema.members.userId, session.userId))
              .orderBy(asc(schema.members.createdAt))
              .limit(1);
            return { data: { ...session, activeOrganizationId: membership?.organizationId ?? null } };
          },
        },
      },
    },
    plugins: [
      organization({
        ac,
        roles,
        creatorRole: "owner",
        // A ShopKeep account belongs to one business: this blocks creating a second
        // organization, and beforeAcceptInvitation below blocks joining a second one.
        allowUserToCreateOrganization: async (user) => {
          const [membership] = await db
            .select({ id: schema.members.id })
            .from(schema.members)
            .where(eq(schema.members.userId, user.id))
            .limit(1);
          return !membership;
        },
        // Deleting cascades every product, order and connection. Needs a confirmation flow first.
        disableOrganizationDeletion: true,
        invitationExpiresIn: INVITATION_TTL_DAYS * 24 * 60 * 60,
        cancelPendingInvitationsOnReInvite: true,
        organizationHooks: {
          beforeCreateInvitation: async ({ invitation }) => {
            assertKnownRole(invitation.role);
          },
          // A ShopKeep account belongs to one business: reject accepting an invitation
          // if the user already has a membership anywhere.
          beforeAcceptInvitation: async ({ user }) => {
            const [membership] = await db
              .select({ id: schema.members.id })
              .from(schema.members)
              .where(eq(schema.members.userId, user.id))
              .limit(1);
            if (membership) {
              throw new APIError("BAD_REQUEST", { message: "This account already belongs to a business" });
            }
          },
          beforeAddMember: async ({ member }) => {
            assertKnownRole(member.role);
          },
          beforeUpdateMemberRole: async ({ newRole }) => {
            assertKnownRole(newRole);
          },
        },
        schema: {
          organization: { modelName: "organizations" },
          member: { modelName: "members" },
          invitation: { modelName: "invitations" },
        },
        sendInvitationEmail: async ({ id, email, organization: org, inviter }) => {
          send(
            invitationEmail({
              to: email,
              invitationId: id,
              inviterName: inviter.user.name,
              organizationName: org.name,
              acceptUrl: acceptInvitationUrl(options.baseURL, id),
              expiresInDays: INVITATION_TTL_DAYS,
            })
          );
        },
      }),
      twoFactor({
        issuer: "ShopKeep",
        backupCodeOptions: { storeBackupCodes: "encrypted" },
        schema: { twoFactor: { modelName: "twoFactors" } },
      }),
      passkey({
        // A passkey only works on the hostname it was created on.
        rpID: new URL(options.baseURL).hostname,
        rpName: "ShopKeep",
        schema: { passkey: { modelName: "passkeys" } },
      }),
      ...(options.plugins ?? []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
