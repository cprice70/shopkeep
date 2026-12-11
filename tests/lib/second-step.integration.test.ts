// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/drizzle/schema";
import { resolveSessionUser } from "@/lib/auth/membership";
import { hasPendingSecondStep } from "@/lib/second-step-code";
import { cookieJar, createHarness, PASSWORD, testDatabaseUrl, totpCode } from "../helpers/auth-harness";

type Harness = ReturnType<typeof createHarness>;

async function member(h: Harness, name: string) {
  const address = h.email(name);
  const headers = await h.signUpVerified(address, name);
  const session = await h.auth.api.getSession({ headers });
  return { address, headers, userId: session!.user.id };
}

async function userRow(h: Harness, userId: string) {
  const [row] = await h.db.select().from(schema.users).where(eq(schema.users.id, userId));
  return row!;
}

/** Password sign-in from a browser with these cookies. Returns the parsed body and absorbs new cookies. */
async function passwordSignIn(h: Harness, jar: ReturnType<typeof cookieJar>, address: string, password = PASSWORD) {
  const response = await h.request("/sign-in/email", {
    method: "POST",
    headers: jar.headers(),
    body: { email: address, password },
  });
  jar.absorb(response);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function submitCode(
  h: Harness,
  jar: ReturnType<typeof cookieJar>,
  code: string,
  options: { trustDevice?: boolean; backup?: boolean } = {}
) {
  const response = await h.request(options.backup ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp", {
    method: "POST",
    headers: jar.headers(),
    body: { code, trustDevice: options.trustDevice ?? false },
  });
  jar.absorb(response);
  const body = (await response.json().catch(() => ({}))) as { code?: string };
  return { status: response.status, code: body.code };
}

const signedIn = (jar: ReturnType<typeof cookieJar>) => jar.has("session_token");

describe.skipIf(!testDatabaseUrl)("second sign-in step", () => {
  const h = createHarness();

  afterAll(async () => {
    await h.cleanup();
  });

  describe("turning it on", () => {
    it("is not on until the first code is accepted", async () => {
      const { headers, userId } = await member(h, "ss-pending");
      const started = await h.request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } });
      const { totpURI } = (await started.json()) as { totpURI: string };
      expect((await userRow(h, userId)).twoFactorEnabled).toBe(false);

      const verified = await h.request("/two-factor/verify-totp", { method: "POST", headers, body: { code: totpCode(totpURI) } });
      expect(verified.status).toBe(200);
      expect((await userRow(h, userId)).twoFactorEnabled).toBe(true);
    });

    it("refuses to start without the right password", async () => {
      const { headers } = await member(h, "ss-badpw");
      const started = await h.request("/two-factor/enable", { method: "POST", headers, body: { password: "not-the-password-1" } });
      expect(started.status).toBeGreaterThanOrEqual(400);
      // lib/auth/errors.ts gives this code its own words.
      expect(((await started.json()) as { code?: string }).code).toBe("INVALID_PASSWORD");
    });

    it("starting setup again replaces the unfinished secret", async () => {
      const { headers, userId } = await member(h, "ss-restart");
      const first = (await (await h.request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } })).json()) as { totpURI: string };
      const second = (await (await h.request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } })).json()) as { totpURI: string };
      expect(second.totpURI).not.toBe(first.totpURI);

      const old = await h.request("/two-factor/verify-totp", { method: "POST", headers, body: { code: totpCode(first.totpURI) } });
      expect(old.status).toBeGreaterThanOrEqual(400);
      expect((await userRow(h, userId)).twoFactorEnabled).toBe(false);

      const current = await h.request("/two-factor/verify-totp", { method: "POST", headers, body: { code: totpCode(second.totpURI) } });
      expect(current.status).toBe(200);
      expect(await h.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId))).toHaveLength(1);
    });

    it("gives ten backup codes when it is turned on", async () => {
      const { headers } = await member(h, "ss-ten");
      const { backupCodes } = await h.enableSecondStep(headers);
      expect(backupCodes).toHaveLength(10);
      expect(new Set(backupCodes).size).toBe(10);
    });

    it("stores the secret and backup codes encrypted, not as shown to the person", async () => {
      const { headers, userId } = await member(h, "ss-stored");
      const { totpURI, backupCodes } = await h.enableSecondStep(headers);
      const [row] = await h.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId));
      const shownSecret = new URL(totpURI).searchParams.get("secret")!;
      expect(row!.secret).not.toContain(shownSecret);
      for (const code of backupCodes) expect(row!.backupCodes).not.toContain(code);
    });

    it("sends nothing when it is turned on", async () => {
      const { headers, address } = await member(h, "ss-quiet");
      const before = h.outbox.filter((m) => m.to === address).length;
      await h.enableSecondStep(headers);
      await h.flushEmails();
      expect(h.outbox.filter((m) => m.to === address)).toHaveLength(before);
    });
  });

  describe("signing in", () => {
    it("asks for a code after a correct password once it is on", async () => {
      const { headers, address } = await member(h, "ss-ask");
      await h.enableSecondStep(headers);
      const jar = cookieJar();
      const result = await passwordSignIn(h, jar, address);
      expect(result.body.twoFactorRedirect).toBe(true);
      expect(signedIn(jar)).toBe(false);
      // The code screen relies on this cookie to know a sign-in is waiting.
      expect(hasPendingSecondStep(jar.names()), jar.names().join(", ")).toBe(true);
    });

    it("leaves no waiting-for-code cookie once signed in, even on a trusted device", async () => {
      const { headers, address } = await member(h, "ss-cookie-gone");
      const { totpURI } = await h.enableSecondStep(headers);
      const jar = cookieJar();
      await passwordSignIn(h, jar, address);
      await submitCode(h, jar, totpCode(totpURI), { trustDevice: true });
      expect(signedIn(jar)).toBe(true);
      expect(hasPendingSecondStep(jar.names()), jar.names().join(", ")).toBe(false);
    });

    it("signs in with a correct code", async () => {
      const { headers, address } = await member(h, "ss-code");
      const { totpURI } = await h.enableSecondStep(headers);
      const jar = cookieJar();
      await passwordSignIn(h, jar, address);
      const result = await submitCode(h, jar, totpCode(totpURI));
      expect(result.status).toBe(200);
      const session = await h.auth.api.getSession({ headers: jar.headers() });
      expect(session?.user.email).toBe(address);
    });

    it("accepts a code from the previous 30-second window", async () => {
      const { headers, address } = await member(h, "ss-drift");
      const { totpURI } = await h.enableSecondStep(headers);
      const jar = cookieJar();
      await passwordSignIn(h, jar, address);
      const result = await submitCode(h, jar, totpCode(totpURI, new Date(Date.now() - 30_000)));
      expect(result.status).toBe(200);
    });

    it("refuses a wrong code", async () => {
      const { headers, address } = await member(h, "ss-wrong");
      const { totpURI } = await h.enableSecondStep(headers);
      const jar = cookieJar();
      await passwordSignIn(h, jar, address);
      const right = totpCode(totpURI);
      const wrong = right === "000000" ? "111111" : "000000";
      const result = await submitCode(h, jar, wrong);
      expect(result.status).toBeGreaterThanOrEqual(400);
      expect(result.code).toBe("INVALID_CODE");
      expect(signedIn(jar)).toBe(false);
    });

    it("refuses a code when no password was entered first", async () => {
      const { headers } = await member(h, "ss-nocookie");
      const { totpURI } = await h.enableSecondStep(headers);
      const result = await submitCode(h, cookieJar(), totpCode(totpURI));
      expect(result.status).toBeGreaterThanOrEqual(400);
      expect(result.code).toBe("INVALID_TWO_FACTOR_COOKIE");
    });

    it("signs in with a backup code, once", async () => {
      const { headers, address } = await member(h, "ss-backup");
      const { backupCodes } = await h.enableSecondStep(headers);

      const first = cookieJar();
      await passwordSignIn(h, first, address);
      expect((await submitCode(h, first, backupCodes[0]!, { backup: true })).status).toBe(200);
      expect(signedIn(first)).toBe(true);

      const second = cookieJar();
      await passwordSignIn(h, second, address);
      const reused = await submitCode(h, second, backupCodes[0]!, { backup: true });
      expect(reused.status).toBeGreaterThanOrEqual(400);
      expect(reused.code).toBe("INVALID_BACKUP_CODE");
      expect(signedIn(second)).toBe(false);
    });

    it("skips the code on a trusted device, and still asks on another", async () => {
      const { headers, address } = await member(h, "ss-trust");
      const { totpURI } = await h.enableSecondStep(headers);

      const trusted = cookieJar();
      await passwordSignIn(h, trusted, address);
      await submitCode(h, trusted, totpCode(totpURI), { trustDevice: true });
      // Sign out of that browser but keep its other cookies, as a real sign-out does.
      const signOut = await h.request("/sign-out", { method: "POST", headers: trusted.headers(), body: {} });
      trusted.absorb(signOut);
      expect(signedIn(trusted)).toBe(false);

      const again = await passwordSignIn(h, trusted, address);
      expect(again.body.twoFactorRedirect).toBeUndefined();
      expect(signedIn(trusted)).toBe(true);

      const other = await passwordSignIn(h, cookieJar(), address);
      expect(other.body.twoFactorRedirect).toBe(true);
    });

    it("locks the second step after 10 wrong codes in a row", async () => {
      const { headers, address } = await member(h, "ss-lock");
      const { totpURI } = await h.enableSecondStep(headers);
      const right = totpCode(totpURI);
      const wrong = right === "000000" ? "111111" : "000000";

      for (let attempt = 0; attempt < 10; attempt++) {
        const jar = cookieJar();
        await passwordSignIn(h, jar, address);
        await submitCode(h, jar, wrong);
      }

      const jar = cookieJar();
      await passwordSignIn(h, jar, address);
      const locked = await submitCode(h, jar, totpCode(totpURI));
      expect(locked.status).toBeGreaterThanOrEqual(400);
      expect(locked.code).toBe("ACCOUNT_TEMPORARILY_LOCKED");
      expect(signedIn(jar)).toBe(false);
    });
  });

  describe("emailed links", () => {
    it("does not let a password reset turn it off, remove passkeys, or sign anyone in", async () => {
      const { headers, address, userId } = await member(h, "ss-reset");
      await h.enableSecondStep(headers);
      await h.insertPasskey(userId, "Phone");

      await h.request("/request-password-reset", { method: "POST", body: { email: address, redirectTo: "/reset-password" } });
      await h.flushEmails();
      const link = new URL(h.linkFor(address, "reset-password"));
      const token = link.searchParams.get("token") ?? link.pathname.split("/").pop()!;

      const newPassword = "an-entirely-new-password-1";
      const reset = await h.request("/reset-password", { method: "POST", body: { token, newPassword } });
      expect(reset.status).toBe(200);
      expect(reset.headers.getSetCookie().some((c) => c.includes("session_token=") && !/max-age=0/i.test(c))).toBe(false);

      expect((await userRow(h, userId)).twoFactorEnabled).toBe(true);
      expect(await h.db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, userId))).toHaveLength(1);

      const jar = cookieJar();
      const result = await passwordSignIn(h, jar, address, newPassword);
      expect(result.body.twoFactorRedirect).toBe(true);
      expect(signedIn(jar)).toBe(false);
    });

    it("does not sign in from a verification link once it is on", async () => {
      const { headers, address } = await member(h, "ss-verify");
      await h.enableSecondStep(headers);
      const before = h.outbox.filter((m) => m.to === address).length;

      await h.request("/send-verification-email", { method: "POST", body: { email: address } });
      await h.flushEmails();
      const sent = h.outbox.filter((m) => m.to === address).slice(before);

      // Either nothing is sent for an already-verified account, or the link it sends signs nobody in.
      for (const message of sent) {
        const url = message.text.match(/https?:\/\/\S+/)?.[0];
        if (!url) continue;
        const target = new URL(url);
        const response = await h.request(`${target.pathname.replace(/^\/api\/auth/, "")}${target.search}`);
        expect(response.headers.getSetCookie().some((c) => c.includes("session_token=") && !/max-age=0/i.test(c))).toBe(false);
      }
    });
  });

  describe("turning it off and backup codes", () => {
    it("lets staff turn it off, and emails them that it happened", async () => {
      const { headers: before, address, userId } = await member(h, "ss-off");
      const { headers } = await h.enableSecondStep(before);

      const response = await h.request("/two-factor/disable", { method: "POST", headers, body: { password: PASSWORD } });
      expect(response.status).toBe(200);
      expect((await userRow(h, userId)).twoFactorEnabled).toBe(false);

      await h.flushEmails();
      const message = h.outbox.find((m) => m.to === address && m.subject === "Your authenticator app was turned off");
      expect(message).toBeDefined();
      expect(message!.text).toContain("/dashboard/account");
    });

    it("sends no email when turning it off is refused", async () => {
      const { headers: before, address } = await member(h, "ss-off-refused");
      const { headers } = await h.enableSecondStep(before);
      const response = await h.request("/two-factor/disable", { method: "POST", headers, body: { password: "not-the-password-1" } });
      expect(response.status).toBeGreaterThanOrEqual(400);
      await h.flushEmails();
      expect(h.outbox.some((m) => m.to === address && m.subject === "Your authenticator app was turned off")).toBe(false);
    });

    it("lets an owner turn it off while owners are not required to have it", async () => {
      let { headers, userId } = await member(h, "ss-owner-free");
      await h.createOrganization(headers, "Free Shop");
      ({ headers } = await h.enableSecondStep(headers));
      const response = await h.request("/two-factor/disable", { method: "POST", headers, body: { password: PASSWORD } });
      expect(response.status).toBe(200);
      expect((await userRow(h, userId)).twoFactorEnabled).toBe(false);
    });

    it("replaces backup codes and the old ones stop working", async () => {
      const { headers: before, address } = await member(h, "ss-newcodes");
      const { backupCodes: old, headers } = await h.enableSecondStep(before);

      const response = await h.request("/two-factor/generate-backup-codes", { method: "POST", headers, body: { password: PASSWORD } });
      expect(response.status).toBe(200);
      const { backupCodes: fresh } = (await response.json()) as { backupCodes: string[] };
      expect(fresh).toHaveLength(10);
      expect(fresh).not.toEqual(old);

      const withOld = cookieJar();
      await passwordSignIn(h, withOld, address);
      expect((await submitCode(h, withOld, old[0]!, { backup: true })).status).toBeGreaterThanOrEqual(400);

      const withFresh = cookieJar();
      await passwordSignIn(h, withFresh, address);
      expect((await submitCode(h, withFresh, fresh[0]!, { backup: true })).status).toBe(200);
    });
  });
});

describe.skipIf(!testDatabaseUrl)("second sign-in step when owners must have it", () => {
  const h = createHarness({ requireOwnerSecondStep: true });

  afterAll(async () => {
    await h.cleanup();
  });

  it("refuses to let an owner turn it off", async () => {
    let { headers, userId } = await member(h, "ss-owner-held");
    await h.createOrganization(headers, "Held Shop");
    ({ headers } = await h.enableSecondStep(headers));

    const response = await h.request("/two-factor/disable", { method: "POST", headers, body: { password: PASSWORD } });
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe("OWNER_SECOND_STEP_REQUIRED");
    expect((await userRow(h, userId)).twoFactorEnabled).toBe(true);
  });

  it("still lets staff turn it off", async () => {
    const { headers: before, userId } = await member(h, "ss-staff-free");
    const { headers } = await h.enableSecondStep(before);
    const response = await h.request("/two-factor/disable", { method: "POST", headers, body: { password: PASSWORD } });
    expect(response.status).toBe(200);
    expect((await userRow(h, userId)).twoFactorEnabled).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("who has to set the authenticator app up", () => {
  const h = createHarness();
  const required = { requireOwnerSecondStep: true };

  afterAll(async () => {
    await h.cleanup();
  });

  async function owner(name: string) {
    const made = await member(h, name);
    await h.createOrganization(made.headers, `${name} shop`);
    return made;
  }

  it("reports setup-required for an owner without it when owners must have it", async () => {
    const { headers } = await owner("req-owner");
    const resolution = await resolveSessionUser(h.auth, h.db, headers, required);
    expect(resolution.status).toBe("setup-required");
    expect(resolution.status === "setup-required" && resolution.user).toMatchObject({ role: "owner", secondStepOn: false });
  });

  it("reports member for that owner once it is on", async () => {
    const { headers: before } = await owner("req-done");
    const { headers } = await h.enableSecondStep(before);
    const resolution = await resolveSessionUser(h.auth, h.db, headers, required);
    expect(resolution.status).toBe("member");
    expect(resolution.status === "member" && resolution.user.secondStepOn).toBe(true);
  });

  it("reports member for an owner without it while the requirement is off, with secondStepOn false", async () => {
    const { headers } = await owner("req-off");
    const resolution = await resolveSessionUser(h.auth, h.db, headers);
    expect(resolution.status).toBe("member");
    expect(resolution.status === "member" && resolution.user.secondStepOn).toBe(false);
  });

  it("never reports setup-required for staff", async () => {
    const ownerSide = await owner("req-boss");
    const session = await h.auth.api.getSession({ headers: ownerSide.headers });
    const staffAddress = h.email("req-staff");
    const invitation = await h.auth.api.createInvitation({
      headers: ownerSide.headers,
      body: { email: staffAddress, role: "staff", organizationId: session!.session.activeOrganizationId! },
    });
    const staffHeaders = await h.signUpVerified(staffAddress, "Staff");
    await h.auth.api.acceptInvitation({ headers: staffHeaders, body: { invitationId: invitation.id } });

    const resolution = await resolveSessionUser(h.auth, h.db, staffHeaders, required);
    expect(resolution.status).toBe("member");
    expect(resolution.status === "member" && resolution.user).toMatchObject({ role: "staff", secondStepOn: false });
  });

  it("treats a half-finished setup as not set up", async () => {
    const { headers } = await owner("req-half");
    await h.request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } });
    const resolution = await resolveSessionUser(h.auth, h.db, headers, required);
    expect(resolution.status).toBe("setup-required");
  });

  it("blocks an owner who was already signed in when the requirement turned on", async () => {
    const { headers } = await owner("req-open-tab");
    expect((await resolveSessionUser(h.auth, h.db, headers)).status).toBe("member");
    expect((await resolveSessionUser(h.auth, h.db, headers, required)).status).toBe("setup-required");
  });
});

describe.skipIf(!testDatabaseUrl)("closing the ways around the second step", () => {
  const h = createHarness();
  const strict = createHarness({ requireOwnerSecondStep: true });
  const limited = createHarness({ rateLimitEnabled: true });

  afterAll(async () => {
    await h.cleanup();
    await strict.cleanup();
    await limited.cleanup();
  });

  it("signs every other device out when the authenticator app is turned on", async () => {
    const { headers: mine, address } = await member(h, "gap-evict");
    // Someone else is already signed in with just the password.
    const theirs = cookieJar();
    await passwordSignIn(h, theirs, address);
    expect(await h.auth.api.getSession({ headers: theirs.headers() })).not.toBeNull();

    const { headers: afterSetup } = await h.enableSecondStep(mine);

    expect(await h.auth.api.getSession({ headers: theirs.headers() })).toBeNull();
    // The device that did the setup stays signed in.
    expect(await h.auth.api.getSession({ headers: afterSetup })).not.toBeNull();
  });

  it("does not sign other devices out when someone merely signs in with a code", async () => {
    const { headers, address } = await member(h, "gap-keep");
    const { totpURI, headers: first } = await h.enableSecondStep(headers);

    const second = cookieJar();
    await passwordSignIn(h, second, address);
    await submitCode(h, second, totpCode(totpURI));

    expect(await h.auth.api.getSession({ headers: first })).not.toBeNull();
    expect(await h.auth.api.getSession({ headers: second.headers() })).not.toBeNull();
  });

  it("refuses to start setup again on an account that already has it on", async () => {
    const { headers: before, userId } = await member(h, "gap-reenable");
    const { headers } = await h.enableSecondStep(before);
    const [row] = await h.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId));

    const again = await h.request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } });

    expect(again.status).toBeGreaterThanOrEqual(400);
    const [after] = await h.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId));
    expect(after!.secret).toBe(row!.secret);
    expect(after!.backupCodes).toBe(row!.backupCodes);
    expect((await userRow(h, userId)).twoFactorEnabled).toBe(true);
  });

  it("forgets trusted devices when the password is reset by email", async () => {
    const { headers, address } = await member(h, "gap-trust-reset");
    const { totpURI } = await h.enableSecondStep(headers);
    const trusted = cookieJar();
    await passwordSignIn(h, trusted, address);
    await submitCode(h, trusted, totpCode(totpURI), { trustDevice: true });

    await h.request("/request-password-reset", { method: "POST", body: { email: address, redirectTo: "/reset-password" } });
    await h.flushEmails();
    const link = new URL(h.linkFor(address, "reset-password"));
    const token = link.searchParams.get("token") ?? link.pathname.split("/").pop()!;
    const newPassword = "another-new-password-22";
    await h.request("/reset-password", { method: "POST", body: { token, newPassword } });

    // The inbox plus a browser that was once trusted must not be enough.
    const result = await passwordSignIn(h, trusted, address, newPassword);
    expect(result.body.twoFactorRedirect).toBe(true);
  });

  it("forgets trusted devices when the password is changed", async () => {
    const { headers: before, address } = await member(h, "gap-trust-change");
    const { totpURI, headers } = await h.enableSecondStep(before);
    const trusted = cookieJar();
    await passwordSignIn(h, trusted, address);
    await submitCode(h, trusted, totpCode(totpURI), { trustDevice: true });

    const newPassword = "changed-password-333";
    const changed = await h.request("/change-password", {
      method: "POST",
      headers,
      body: { currentPassword: PASSWORD, newPassword, revokeOtherSessions: true },
    });
    expect(changed.status).toBe(200);

    const result = await passwordSignIn(h, trusted, address, newPassword);
    expect(result.body.twoFactorRedirect).toBe(true);
  });

  it("forgets trusted devices when the authenticator app is turned off and on again", async () => {
    const { headers: before, address } = await member(h, "gap-trust-cycle");
    const first = await h.enableSecondStep(before);
    const trusted = cookieJar();
    await passwordSignIn(h, trusted, address);
    await submitCode(h, trusted, totpCode(first.totpURI), { trustDevice: true });

    // The trusted browser turns it off, then the owner turns it on again elsewhere.
    await h.request("/two-factor/disable", { method: "POST", headers: first.headers, body: { password: PASSWORD } });
    const fresh = cookieJar();
    await passwordSignIn(h, fresh, address);
    await h.enableSecondStep(fresh.headers());

    const result = await passwordSignIn(h, trusted, address);
    expect(result.body.twoFactorRedirect).toBe(true);
  });

  it("limits password guesses against turning it off", async () => {
    await limited.db.delete(schema.rateLimits);
    const { headers: before } = await member(limited, "gap-limit");
    const { headers } = await limited.enableSecondStep(before);
    headers.set("x-forwarded-for", "203.0.113.44");

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await limited.request("/two-factor/disable", { method: "POST", headers, body: { password: "wrong-guess-number-1" } });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 5).every((status) => status !== 429)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  describe("an owner who hasn't set it up, when owners must", () => {
    async function blockedOwner(name: string) {
      const made = await member(strict, name);
      const organization = await strict.createOrganization(made.headers, `${name} shop`);
      return { ...made, organizationId: organization.id };
    }

    it.each([
      ["invite someone", "/organization/invite-member", (organizationId: string) => ({ email: "intruder@example.com", role: "staff", organizationId })],
      ["rename the business", "/organization/update", (organizationId: string) => ({ organizationId, data: { name: "Hijacked" } })],
      ["change the password", "/change-password", () => ({ currentPassword: PASSWORD, newPassword: "replaced-password-44" })],
    ])("cannot %s through the auth endpoints", async (_what, path, body) => {
      const { headers, organizationId } = await blockedOwner(`gap-block-${path.replace(/\W/g, "")}`);
      const response = await strict.request(path, { method: "POST", headers, body: body(organizationId) });
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code?: string }).code).toBe("SECOND_STEP_REQUIRED");
    });

    it("cannot read the member list", async () => {
      const { headers } = await blockedOwner("gap-block-read");
      const response = await strict.request("/organization/get-full-organization", { headers });
      expect(response.status).toBe(403);
    });

    it("cannot add a passkey, which would skip the code for good", async () => {
      const { headers } = await blockedOwner("gap-block-passkey");
      const response = await strict.request("/passkey/generate-register-options", { headers });
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code?: string }).code).toBe("SECOND_STEP_REQUIRED");
    });

    it("can still set the authenticator app up, read their session and sign out", async () => {
      const { headers } = await blockedOwner("gap-block-allowed");
      expect((await strict.request("/get-session", { headers })).status).toBe(200);
      const { headers: after } = await strict.enableSecondStep(headers);
      expect((await strict.request("/sign-out", { method: "POST", headers: after, body: {} })).status).toBe(200);
    });

    it("is let through once it is set up", async () => {
      const { headers: before, organizationId } = await blockedOwner("gap-block-done");
      const { headers } = await strict.enableSecondStep(before);
      const response = await strict.request("/organization/update", {
        method: "POST",
        headers,
        body: { organizationId, data: { name: "Renamed properly" } },
      });
      expect(response.status).toBe(200);
    });

    it("does not hold staff or someone without a business to this", async () => {
      const { headers } = await member(strict, "gap-block-nobody");
      const response = await strict.request("/passkey/generate-register-options", { headers });
      expect(response.status).toBe(200);
    });

    it("sends no email when an owner is refused turning it off", async () => {
      const { headers: before, address } = await blockedOwner("gap-block-noemail");
      const { headers } = await strict.enableSecondStep(before);
      const response = await strict.request("/two-factor/disable", { method: "POST", headers, body: { password: PASSWORD } });
      expect(response.status).toBe(403);
      await strict.flushEmails();
      expect(strict.outbox.some((m) => m.to === address && m.subject === "Your authenticator app was turned off")).toBe(false);
    });
  });
});
