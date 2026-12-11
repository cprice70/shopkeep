// @vitest-environment node
import { and, eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/drizzle/schema";
import { resolveSessionUser } from "@/lib/auth/membership";
import { resetSecondStep } from "@/lib/auth/reset-second-step";
import { cookieJar, createHarness, PASSWORD, testDatabaseUrl, totpCode } from "../helpers/auth-harness";

describe.skipIf(!testDatabaseUrl)("resetSecondStep", () => {
  const h = createHarness();

  afterAll(async () => {
    await h.cleanup();
  });

  /** An owner with the authenticator on, two passkeys, a trusted device and two live sessions. */
  async function protectedOwner(name: string) {
    const address = h.email(name);
    const first = await h.signUpVerified(address, name);
    await h.createOrganization(first, `${name} shop`);
    const userId = (await h.auth.api.getSession({ headers: first }))!.user.id;
    const { totpURI } = await h.enableSecondStep(first);
    await h.insertPasskey(userId, "Laptop");
    await h.insertPasskey(userId, "Phone");

    // A second browser signs in and trusts itself.
    const jar = cookieJar();
    const signIn = await h.request("/sign-in/email", { method: "POST", headers: jar.headers(), body: { email: address, password: PASSWORD } });
    jar.absorb(signIn);
    const verify = await h.request("/two-factor/verify-totp", {
      method: "POST",
      headers: jar.headers(),
      body: { code: totpCode(totpURI), trustDevice: true },
    });
    jar.absorb(verify);
    return { address, userId, trustedBrowser: jar };
  }

  const rows = {
    twoFactors: (userId: string) => h.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId)),
    passkeys: (userId: string) => h.db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, userId)),
    sessions: (userId: string) => h.db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId)),
    trusted: (userId: string) =>
      h.db
        .select()
        .from(schema.verifications)
        .where(and(eq(schema.verifications.value, userId), like(schema.verifications.identifier, "trust-device-%"))),
  };

  it("clears the authenticator app, backup codes, passkeys, trusted devices and sessions, and nothing else", async () => {
    const target = await protectedOwner("reset-target");
    const bystander = await protectedOwner("reset-bystander");

    // What the reset is expected to remove really is there first.
    expect(await rows.twoFactors(target.userId)).toHaveLength(1);
    expect(await rows.trusted(target.userId)).not.toHaveLength(0);
    const sessionsBefore = (await rows.sessions(target.userId)).length;
    expect(sessionsBefore).toBeGreaterThanOrEqual(2);
    const trustedBefore = (await rows.trusted(target.userId)).length;

    const result = await resetSecondStep(h.db, target.address);

    expect(result).toEqual({
      found: true,
      userId: target.userId,
      name: "reset-target",
      email: target.address,
      hadAuthenticator: true,
      passkeysRemoved: 2,
      sessionsEnded: sessionsBefore,
      trustedDevicesCleared: trustedBefore,
    });

    const [user] = await h.db.select().from(schema.users).where(eq(schema.users.id, target.userId));
    expect(user!.twoFactorEnabled).toBe(false);
    expect(await rows.twoFactors(target.userId)).toHaveLength(0);
    expect(await rows.passkeys(target.userId)).toHaveLength(0);
    expect(await rows.sessions(target.userId)).toHaveLength(0);
    expect(await rows.trusted(target.userId)).toHaveLength(0);

    // Still an owner of the same business.
    const memberships = await h.db.select().from(schema.members).where(eq(schema.members.userId, target.userId));
    expect(memberships).toHaveLength(1);
    expect(memberships[0]!.role).toBe("owner");

    // Someone else's protection is untouched.
    expect(await rows.twoFactors(bystander.userId)).toHaveLength(1);
    expect(await rows.passkeys(bystander.userId)).toHaveLength(2);
    expect((await rows.sessions(bystander.userId)).length).toBeGreaterThanOrEqual(2);
  });

  it("leaves the password working, with no code asked, and sends an owner back to setup when owners must have it", async () => {
    const { address, trustedBrowser } = await protectedOwner("reset-signin");
    await resetSecondStep(h.db, address);

    // The old session is gone.
    expect(await h.auth.api.getSession({ headers: trustedBrowser.headers() })).toBeNull();

    const jar = cookieJar();
    const response = await h.request("/sign-in/email", { method: "POST", headers: jar.headers(), body: { email: address, password: PASSWORD } });
    jar.absorb(response);
    expect(((await response.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBeUndefined();

    const resolution = await resolveSessionUser(h.auth, h.db, jar.headers(), { requireOwnerSecondStep: true });
    expect(resolution.status).toBe("setup-required");
  });

  it("finds the account whatever case the email is typed in", async () => {
    const { address } = await protectedOwner("reset-case");
    const result = await resetSecondStep(h.db, `  ${address.toUpperCase()} `);
    expect(result.found).toBe(true);
  });

  it("reports an unknown email without changing anything", async () => {
    expect(await resetSecondStep(h.db, h.email("nobody-here"))).toEqual({ found: false });
  });

  it("is safe to run twice", async () => {
    const { address } = await protectedOwner("reset-twice");
    await resetSecondStep(h.db, address);
    const again = await resetSecondStep(h.db, address);
    expect(again).toMatchObject({
      found: true,
      hadAuthenticator: false,
      passkeysRemoved: 0,
      sessionsEnded: 0,
      trustedDevicesCleared: 0,
    });
  });
});
