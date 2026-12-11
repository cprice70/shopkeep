// @vitest-environment node
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/drizzle/schema";
import { BASE_URL, createHarness, PASSWORD, testDatabaseUrl } from "../helpers/auth-harness";
import { findPendingInvitation, findPendingInvitationsForEmail } from "@/lib/auth/invitations";
import { resolveSessionUser } from "@/lib/auth/membership";

describe.skipIf(!testDatabaseUrl)("auth", () => {
  const h = createHarness();

  afterAll(async () => {
    await h.cleanup();
  });

  async function roleOf(organizationId: string, address: string) {
    const [row] = await h.db
      .select({ role: schema.members.role })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(and(eq(schema.members.organizationId, organizationId), eq(schema.users.email, address)));
    return row?.role ?? null;
  }

  describe("signup and verification", () => {
    it("blocks sign-in until the email is verified", async () => {
      const address = h.email("unverified");
      await h.auth.api.signUpEmail({ body: { email: address, password: PASSWORD, name: "Unverified" } });
      await expect(h.signIn(address)).rejects.toThrow(/not verified/i);
    });

    it("sends a verification link that lets the user sign in", async () => {
      const address = h.email("verified");
      const headers = await h.signUpVerified(address, "Verified");
      const session = await h.auth.api.getSession({ headers });
      expect(session?.user.email).toBe(address);
      expect(session?.user.emailVerified).toBe(true);
      expect(h.outbox.find((m) => m.to === address)?.subject).toBe("Verify your email for ShopKeep");
    });

    it("rejects passwords shorter than 12 characters", async () => {
      await expect(
        h.auth.api.signUpEmail({ body: { email: h.email("short"), password: "short-pass", name: "Short" } })
      ).rejects.toThrow(/too short/i);
    });

    it("returns success for a duplicate signup without creating a second user", async () => {
      const address = h.email("duplicate");
      await h.auth.api.signUpEmail({ body: { email: address, password: PASSWORD, name: "First" } });
      await expect(
        h.auth.api.signUpEmail({ body: { email: address, password: PASSWORD, name: "Second" } })
      ).resolves.toBeDefined();
      const rows = await h.db.select().from(schema.users).where(eq(schema.users.email, address));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.name).toBe("First");
    });
  });

  describe("onboarding", () => {
    it("makes the creator the owner of a new organization", async () => {
      const address = h.email("founder");
      const headers = await h.signUpVerified(address, "Founder");
      const organization = await h.createOrganization(headers, "Founder Goods");
      expect(await roleOf(organization.id, address)).toBe("owner");
    });

    it("does not let a user with a membership create another organization", async () => {
      const address = h.email("second-org");
      const headers = await h.signUpVerified(address, "Second Org");
      await h.createOrganization(headers, "First Shop");
      await expect(h.createOrganization(headers, "Second Shop")).rejects.toThrow();
    });

    it("sets the active organization when a member signs in", async () => {
      const address = h.email("returning");
      const first = await h.signUpVerified(address, "Returning");
      const organization = await h.createOrganization(first, "Returning Shop");
      const headers = await h.signIn(address);
      const session = await h.auth.api.getSession({ headers });
      expect(session?.session.activeOrganizationId).toBe(organization.id);
    });
  });

  describe("resolveSessionUser", () => {
    it("is anonymous without a session cookie", async () => {
      expect(await resolveSessionUser(h.auth, h.db, new Headers())).toEqual({ status: "anonymous" });
    });

    it("reports no membership for a verified user who hasn't onboarded", async () => {
      const address = h.email("no-org");
      const headers = await h.signUpVerified(address, "No Org");
      const result = await resolveSessionUser(h.auth, h.db, headers);
      expect(result).toMatchObject({ status: "no-membership", user: { email: address, name: "No Org" } });
    });

    it("returns the owner's SessionUser after onboarding", async () => {
      const address = h.email("resolver-owner");
      const headers = await h.signUpVerified(address, "Resolver Owner");
      const organization = await h.createOrganization(headers, "Resolver Shop");
      const result = await resolveSessionUser(h.auth, h.db, headers);
      expect(result).toEqual({
        status: "member",
        user: {
          id: expect.any(String),
          email: address,
          name: "Resolver Owner",
          role: "owner",
          organizationId: organization.id,
          secondStepOn: false,
        },
      });
    });
  });

  describe("invitations", () => {
    it("invites staff by email, and the invitee joins as staff", async () => {
      const ownerEmail = h.email("inviting-owner");
      const staffEmail = h.email("invited-staff");
      const ownerHeaders = await h.signUpVerified(ownerEmail, "Inviting Owner");
      const organization = await h.createOrganization(ownerHeaders, "Invite Shop");

      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: staffEmail, role: "staff", organizationId: organization.id },
      });
      await h.flushEmails();

      expect(h.linkFor(staffEmail, "accept-invitation")).toBe(
        `http://localhost:3000/accept-invitation/${invitation.id}`
      );
      expect(await findPendingInvitation(h.db, invitation.id)).toEqual({
        id: invitation.id,
        email: staffEmail,
        organizationName: "Invite Shop",
        inviterName: "Inviting Owner",
      });

      const staffHeaders = await h.signUpVerified(staffEmail, "Invited Staff");
      await h.auth.api.acceptInvitation({ headers: staffHeaders, body: { invitationId: invitation.id } });

      expect(await roleOf(organization.id, staffEmail)).toBe("staff");
      expect(await findPendingInvitation(h.db, invitation.id)).toBeNull();
      expect(await resolveSessionUser(h.auth, h.db, staffHeaders)).toMatchObject({
        status: "member",
        user: { email: staffEmail, role: "staff", organizationId: organization.id },
      });
    });

    it("does not let staff invite anyone", async () => {
      const ownerHeaders = await h.signUpVerified(h.email("owner-b"), "Owner B");
      const organization = await h.createOrganization(ownerHeaders, "Shop B");
      const staffEmail = h.email("staff-b");
      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: staffEmail, role: "staff", organizationId: organization.id },
      });
      const staffHeaders = await h.signUpVerified(staffEmail, "Staff B");
      await h.auth.api.acceptInvitation({ headers: staffHeaders, body: { invitationId: invitation.id } });

      await expect(
        h.auth.api.createInvitation({
          headers: staffHeaders,
          body: { email: h.email("friend-b"), role: "staff", organizationId: organization.id },
        })
      ).rejects.toThrow();
    });

    it("removes access on the next request when a member is removed", async () => {
      const ownerHeaders = await h.signUpVerified(h.email("owner-c"), "Owner C");
      const organization = await h.createOrganization(ownerHeaders, "Shop C");
      const staffEmail = h.email("staff-c");
      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: staffEmail, role: "staff", organizationId: organization.id },
      });
      const staffHeaders = await h.signUpVerified(staffEmail, "Staff C");
      await h.auth.api.acceptInvitation({ headers: staffHeaders, body: { invitationId: invitation.id } });

      await h.auth.api.removeMember({
        headers: ownerHeaders,
        body: { memberIdOrEmail: staffEmail, organizationId: organization.id },
      });

      expect(await resolveSessionUser(h.auth, h.db, staffHeaders)).toMatchObject({ status: "no-membership" });
    });

    it("rejects accepting a second invitation when the user already belongs to a business", async () => {
      const ownerAAddress = h.email("owner-a-already");
      const ownerAHeaders = await h.signUpVerified(ownerAAddress, "Owner A Already");
      await h.createOrganization(ownerAHeaders, "Shop A Already");

      const ownerBHeaders = await h.signUpVerified(h.email("owner-b-already"), "Owner B Already");
      const organizationB = await h.createOrganization(ownerBHeaders, "Shop B Already");
      const invitation = await h.auth.api.createInvitation({
        headers: ownerBHeaders,
        body: { email: ownerAAddress, role: "staff", organizationId: organizationB.id },
      });

      await expect(
        h.auth.api.acceptInvitation({ headers: ownerAHeaders, body: { invitationId: invitation.id } })
      ).rejects.toThrow(/already belongs/);

      expect(await roleOf(organizationB.id, ownerAAddress)).toBeNull();
    });

    it("rejects accepting an invitation when the signed-in user's email doesn't match", async () => {
      const ownerHeaders = await h.signUpVerified(h.email("owner-mismatch"), "Owner Mismatch");
      const organization = await h.createOrganization(ownerHeaders, "Shop Mismatch");
      const invitedEmail = h.email("invited-mismatch");
      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: invitedEmail, role: "staff", organizationId: organization.id },
      });

      const otherAddress = h.email("other-mismatch");
      const otherHeaders = await h.signUpVerified(otherAddress, "Other Mismatch");

      await expect(
        h.auth.api.acceptInvitation({ headers: otherHeaders, body: { invitationId: invitation.id } })
      ).rejects.toThrow();

      expect(await roleOf(organization.id, otherAddress)).toBeNull();
      expect(await roleOf(organization.id, invitedEmail)).toBeNull();
    });

    it("returns null for an unknown invitation id", async () => {
      expect(await findPendingInvitation(h.db, "does-not-exist")).toBeNull();
    });
  });

  describe("password reset", () => {
    it("emails a reset link, changes the password and revokes existing sessions", async () => {
      const address = h.email("forgetful");
      const oldSession = await h.signUpVerified(address, "Forgetful");

      await h.auth.api.requestPasswordReset({ body: { email: address, redirectTo: "/reset-password" } });
      await h.flushEmails();

      const link = new URL(h.linkFor(address, "reset-password"));
      expect(h.outbox.find((m) => m.to === address && m.subject.includes("Reset"))).toBeDefined();
      const token = link.pathname.split("/").pop()!;

      await h.auth.api.resetPassword({ body: { token, newPassword: "a-brand-new-password" } });

      expect(await h.auth.api.getSession({ headers: oldSession })).toBeNull();
      await expect(h.signIn(address)).rejects.toThrow();
      await expect(h.signIn(address, "a-brand-new-password")).resolves.toBeInstanceOf(Headers);
    });

    it("does not reveal whether an email exists", async () => {
      await expect(
        h.auth.api.requestPasswordReset({ body: { email: h.email("nobody"), redirectTo: "/reset-password" } })
      ).resolves.toMatchObject({ status: true });
    });
  });

  describe("active organization sync", () => {
    /** The sessions row behind a set of cookie headers. */
    async function sessionRow(headers: Headers) {
      const value = decodeURIComponent(headers.get("cookie")!.split("=").slice(1).join("="));
      const token = value.split(".")[0]!;
      const [row] = await h.db.select().from(schema.sessions).where(eq(schema.sessions.token, token));
      if (!row) throw new Error("No session row for cookie");
      return row;
    }

    async function setActiveOrganization(headers: Headers, organizationId: string | null) {
      const row = await sessionRow(headers);
      await h.db
        .update(schema.sessions)
        .set({ activeOrganizationId: organizationId })
        .where(eq(schema.sessions.id, row.id));
    }

    /**
     * A user who owns their own shop, then has a second membership added directly. Accounts can no
     * longer accept a second invitation, but resolveSessionUser must still cope with a pre-existing
     * second row in `members` (e.g. data from before that rule, or a direct admin action).
     */
    async function ownerAndStaffElsewhere(prefix: string) {
      const userEmail = h.email(`${prefix}-user`);
      const userHeaders = await h.signUpVerified(userEmail, `${prefix} User`);
      const own = await h.createOrganization(userHeaders, `${prefix} Own Shop`);

      const otherOwnerHeaders = await h.signUpVerified(h.email(`${prefix}-other-owner`), `${prefix} Other`);
      const other = await h.createOrganization(otherOwnerHeaders, `${prefix} Other Shop`);

      const [user] = await h.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, userEmail));
      await h.db.insert(schema.members).values({ organizationId: other.id, userId: user!.id, role: "staff" });

      return { userEmail, userHeaders, own, other, otherOwnerHeaders };
    }

    it("follows the session's active organization when the user has two memberships", async () => {
      const { userHeaders, own, other } = await ownerAndStaffElsewhere("two-orgs");

      await setActiveOrganization(userHeaders, own.id);
      expect(await resolveSessionUser(h.auth, h.db, userHeaders)).toMatchObject({
        status: "member",
        user: { role: "owner", organizationId: own.id },
      });

      await setActiveOrganization(userHeaders, other.id);
      expect(await resolveSessionUser(h.auth, h.db, userHeaders)).toMatchObject({
        status: "member",
        user: { role: "staff", organizationId: other.id },
      });
    });

    it("moves a stale active organization to the remaining membership and saves it", async () => {
      const { userEmail, userHeaders, own, other, otherOwnerHeaders } = await ownerAndStaffElsewhere("stale-org");
      await setActiveOrganization(userHeaders, other.id);

      await h.auth.api.removeMember({
        headers: otherOwnerHeaders,
        body: { memberIdOrEmail: userEmail, organizationId: other.id },
      });

      expect(await resolveSessionUser(h.auth, h.db, userHeaders)).toMatchObject({
        status: "member",
        user: { role: "owner", organizationId: own.id },
      });
      expect((await sessionRow(userHeaders)).activeOrganizationId).toBe(own.id);
    });

    it("saves the membership's organization when the session has no active organization", async () => {
      const address = h.email("null-active");
      const headers = await h.signUpVerified(address, "Null Active");
      const organization = await h.createOrganization(headers, "Null Active Shop");
      await setActiveOrganization(headers, null);

      expect(await resolveSessionUser(h.auth, h.db, headers)).toMatchObject({
        status: "member",
        user: { role: "owner", organizationId: organization.id },
      });
      expect((await sessionRow(headers)).activeOrganizationId).toBe(organization.id);
    });
  });

  describe("findPendingInvitation", () => {
    async function inviteStaff(prefix: string) {
      const ownerHeaders = await h.signUpVerified(h.email(`${prefix}-owner`), `${prefix} Owner`);
      const organization = await h.createOrganization(ownerHeaders, `${prefix} Shop`);
      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: h.email(`${prefix}-staff`), role: "staff", organizationId: organization.id },
      });
      return { ownerHeaders, organization, invitation };
    }

    it("returns null for an expired invitation", async () => {
      const { invitation } = await inviteStaff("expired");
      expect(await findPendingInvitation(h.db, invitation.id)).not.toBeNull();

      await h.db
        .update(schema.invitations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(schema.invitations.id, invitation.id));

      expect(await findPendingInvitation(h.db, invitation.id)).toBeNull();
    });

    it("returns null for a canceled invitation", async () => {
      const { ownerHeaders, invitation } = await inviteStaff("canceled");
      expect(await findPendingInvitation(h.db, invitation.id)).not.toBeNull();

      await h.auth.api.cancelInvitation({ headers: ownerHeaders, body: { invitationId: invitation.id } });

      expect(await findPendingInvitation(h.db, invitation.id)).toBeNull();
    });
  });

  describe("findPendingInvitationsForEmail", () => {
    it("matches case-insensitively and excludes expired and canceled invitations", async () => {
      const ownerHeaders = await h.signUpVerified(h.email("for-email-owner"), "For Email Owner");
      const organization = await h.createOrganization(ownerHeaders, "For Email Shop");
      const invitedEmail = h.email("for-email-invitee");

      const invitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: invitedEmail, role: "staff", organizationId: organization.id },
      });

      const expiredInvitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: h.email("for-email-expired"), role: "staff", organizationId: organization.id },
      });
      await h.db
        .update(schema.invitations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(schema.invitations.id, expiredInvitation.id));

      const canceledInvitation = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: h.email("for-email-canceled"), role: "staff", organizationId: organization.id },
      });
      await h.auth.api.cancelInvitation({ headers: ownerHeaders, body: { invitationId: canceledInvitation.id } });

      const upperCased = invitedEmail.toUpperCase();
      const results = await findPendingInvitationsForEmail(h.db, upperCased);

      expect(results).toEqual([
        {
          id: invitation.id,
          email: invitedEmail,
          organizationName: "For Email Shop",
          inviterName: "For Email Owner",
        },
      ]);

      expect(await findPendingInvitationsForEmail(h.db, h.email("for-email-expired"))).toEqual([]);
      expect(await findPendingInvitationsForEmail(h.db, h.email("for-email-canceled"))).toEqual([]);
    });

    it("returns newest first when there are multiple invitations", async () => {
      const ownerHeaders = await h.signUpVerified(h.email("for-email-multi-owner"), "For Email Multi Owner");
      const organizationA = await h.createOrganization(ownerHeaders, "For Email Multi Shop A");

      const otherOwnerHeaders = await h.signUpVerified(h.email("for-email-multi-owner-b"), "For Email Multi Owner B");
      const organizationB = await h.createOrganization(otherOwnerHeaders, "For Email Multi Shop B");

      const invitedEmail = h.email("for-email-multi-invitee");
      const first = await h.auth.api.createInvitation({
        headers: ownerHeaders,
        body: { email: invitedEmail, role: "staff", organizationId: organizationA.id },
      });
      const second = await h.auth.api.createInvitation({
        headers: otherOwnerHeaders,
        body: { email: invitedEmail, role: "staff", organizationId: organizationB.id },
      });

      const results = await findPendingInvitationsForEmail(h.db, invitedEmail);
      expect(results.map((r) => r.id)).toEqual([second.id, first.id]);
    });
  });

  describe("client IP detection", () => {
    it("reads the client IP from Vercel's header, then x-forwarded-for", () => {
      expect(h.auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual([
        "x-vercel-forwarded-for",
        "x-forwarded-for",
      ]);
    });
  });

  describe("roles", () => {
    it("rejects inviting someone with a role other than owner or staff", async () => {
      const owner = await h.signUpVerified(h.email("role-owner"), "Role Owner");
      const organization = await h.createOrganization(owner, "Role Shop");
      await expect(
        h.auth.api.createInvitation({
          headers: owner,
          body: { email: h.email("role-admin"), role: "admin" as "staff", organizationId: organization.id },
        })
      ).rejects.toThrow(/owner or staff/);
    });

    it("rejects a role list containing anything other than owner or staff", async () => {
      const owner = await h.signUpVerified(h.email("roles-owner"), "Roles Owner");
      const organization = await h.createOrganization(owner, "Roles Shop");
      await expect(
        h.auth.api.createInvitation({
          headers: owner,
          body: {
            email: h.email("roles-mixed"),
            role: ["staff", "member"] as unknown as "staff",
            organizationId: organization.id,
          },
        })
      ).rejects.toThrow(/owner or staff/);
    });

    it("lets a staff invitation be accepted, and rejects changing the member to an unknown role", async () => {
      const ownerAddress = h.email("promote-owner");
      const owner = await h.signUpVerified(ownerAddress, "Promote Owner");
      const organization = await h.createOrganization(owner, "Promote Shop");
      const staffAddress = h.email("promote-staff");
      const invitation = await h.auth.api.createInvitation({
        headers: owner,
        body: { email: staffAddress, role: "staff", organizationId: organization.id },
      });
      const staff = await h.signUpVerified(staffAddress, "Promote Staff");
      const accepted = await h.auth.api.acceptInvitation({
        headers: staff,
        body: { invitationId: invitation.id },
      });
      expect(await roleOf(organization.id, staffAddress)).toBe("staff");

      await expect(
        h.auth.api.updateMemberRole({
          headers: owner,
          body: { memberId: accepted!.member.id, role: "admin" as "staff", organizationId: organization.id },
        })
      ).rejects.toThrow(/owner or staff/);
      expect(await roleOf(organization.id, staffAddress)).toBe("staff");
    });
  });
});

describe.skipIf(!testDatabaseUrl)("auth rate limiting", () => {
  const limited = createHarness({ rateLimitEnabled: true });

  afterAll(async () => {
    await limited.cleanup();
  });

  it("returns 429 after 5 sign-in attempts in a minute", async () => {
    // Counters persist in the test database between runs.
    await limited.db.delete(schema.rateLimits);

    const attempt = () =>
      limited.auth.handler(
        new Request(`${BASE_URL}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: BASE_URL,
            "x-forwarded-for": "203.0.113.7",
          },
          body: JSON.stringify({ email: limited.email("attacker"), password: "wrong-password-123" }),
        })
      );

    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await attempt()).status);

    expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});
