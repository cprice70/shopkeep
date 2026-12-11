import { asc, eq } from "drizzle-orm";
import { members, sessions } from "@/drizzle/schema";
import type { SessionUser } from "@/types/auth";
import type { Auth, Database } from "./create-auth";

export type SessionResolution =
  | { status: "anonymous" }
  | { status: "no-membership"; user: { id: string; email: string; name: string } }
  | { status: "member"; user: SessionUser }
  /** An owner who must turn the authenticator app on before using the app. */
  | { status: "setup-required"; user: SessionUser };

export interface ResolveOptions {
  /** See ownerSecondStepRequired in lib/auth/second-step.ts. */
  requireOwnerSecondStep?: boolean;
}

/**
 * Turns request headers into ShopKeep's SessionUser. Membership is read from the
 * database on every call, so a removed member loses access on their next request.
 */
export async function resolveSessionUser(
  auth: Auth,
  db: Database,
  headers: Headers,
  options: ResolveOptions = {}
): Promise<SessionResolution> {
  const session = await auth.api.getSession({ headers });
  if (!session) return { status: "anonymous" };

  const { id, email, name } = session.user;
  const memberships = await db
    .select({ organizationId: members.organizationId, role: members.role })
    .from(members)
    .where(eq(members.userId, id))
    .orderBy(asc(members.createdAt));

  // The session can be created before a membership exists (right after verification),
  // or point at an organization the user was removed from. Fall back to the oldest membership.
  const activeOrganizationId = session.session.activeOrganizationId ?? null;
  const membership = memberships.find((m) => m.organizationId === activeOrganizationId) ?? memberships[0];

  if (!membership) return { status: "no-membership", user: { id, email, name } };

  // When we fell back, save the chosen organization as the session's active one. Better Auth
  // endpoints and client hooks read that column, so without this they would keep acting on a
  // missing or stale organization while the server acts on this one.
  if (membership.organizationId !== activeOrganizationId) {
    await db
      .update(sessions)
      .set({ activeOrganizationId: membership.organizationId })
      .where(eq(sessions.id, session.session.id));
  }

  // Only true once the first code was accepted; a half-finished setup doesn't count.
  const secondStepOn = session.user.twoFactorEnabled === true;
  const user: SessionUser = { id, email, name, role: membership.role, organizationId: membership.organizationId, secondStepOn };

  // Checked here, on every request, so it takes effect at once for sessions that
  // are already signed in and can't be skipped by calling an API route directly.
  if (options.requireOwnerSecondStep && user.role === "owner" && !secondStepOn) {
    return { status: "setup-required", user };
  }
  return { status: "member", user };
}
