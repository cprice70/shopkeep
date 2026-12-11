// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResolution } from "@/lib/auth/membership";
import type { SessionUser } from "@/types/auth";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(path);
  },
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth/server", () => ({ getAuth: () => ({}) }));
vi.mock("@/lib/auth/membership", () => ({ resolveSessionUser: vi.fn() }));

const { resolveSessionUser } = await import("@/lib/auth/membership");
const { requireActiveMember, requireAuth, requireOwner, requireSession, requireSetupSession } = await import("@/lib/auth");
const { ForbiddenError, SecondStepRequiredError, UnauthorizedError } = await import("@/lib/auth/guard-errors");

const owner: SessionUser = {
  id: "u1",
  email: "owner@example.com",
  name: "Owner",
  role: "owner",
  organizationId: "o1",
  secondStepOn: true,
};
const unprotectedOwner: SessionUser = { ...owner, secondStepOn: false };
const staff: SessionUser = { ...owner, id: "u2", email: "staff@example.com", name: "Staff", role: "staff" };
const noMembership: SessionResolution = {
  status: "no-membership",
  user: { id: "u3", email: "new@example.com", name: "New" },
};

function resolveTo(resolution: SessionResolution) {
  vi.mocked(resolveSessionUser).mockResolvedValue(resolution);
}

beforeEach(() => {
  vi.mocked(resolveSessionUser).mockReset();
});

describe("requireAuth", () => {
  it("throws Unauthorized for an anonymous request", async () => {
    resolveTo({ status: "anonymous" });
    await expect(requireAuth()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("throws Unauthorized for a user without a membership", async () => {
    resolveTo(noMembership);
    await expect(requireAuth()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("returns the member", async () => {
    resolveTo({ status: "member", user: staff });
    await expect(requireAuth()).resolves.toEqual(staff);
  });
});

describe("requireOwner", () => {
  it("throws Forbidden for staff", async () => {
    resolveTo({ status: "member", user: staff });
    await expect(requireOwner()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns the owner", async () => {
    resolveTo({ status: "member", user: owner });
    await expect(requireOwner()).resolves.toEqual(owner);
  });
});

describe("requireActiveMember", () => {
  it("redirects an anonymous request to /login", async () => {
    resolveTo({ status: "anonymous" });
    await expect(requireActiveMember()).rejects.toThrow(/^\/login$/);
  });

  it("redirects a user without a membership to /onboarding", async () => {
    resolveTo(noMembership);
    await expect(requireActiveMember()).rejects.toThrow(/^\/onboarding$/);
  });

  it("returns the member", async () => {
    resolveTo({ status: "member", user: owner });
    await expect(requireActiveMember()).resolves.toEqual(owner);
  });
});

describe("requireSession", () => {
  it("redirects an anonymous request to /login", async () => {
    resolveTo({ status: "anonymous" });
    await expect(requireSession()).rejects.toThrow(/^\/login$/);
  });

  it("returns a session without a membership", async () => {
    resolveTo(noMembership);
    await expect(requireSession()).resolves.toEqual(noMembership);
  });
});

describe("an owner who still has to set up the authenticator app", () => {
  beforeEach(() => resolveTo({ status: "setup-required", user: unprotectedOwner }));

  it("is refused by requireAuth with its own error, so API routes can say why", async () => {
    await expect(requireAuth()).rejects.toBeInstanceOf(SecondStepRequiredError);
  });

  it("is refused by requireOwner the same way", async () => {
    await expect(requireOwner()).rejects.toBeInstanceOf(SecondStepRequiredError);
  });

  it("is sent to setup by dashboard pages", async () => {
    await expect(requireActiveMember()).rejects.toThrow("/account-setup");
  });

  it("is let into the setup page", async () => {
    await expect(requireSetupSession()).resolves.toEqual(unprotectedOwner);
  });

  it("is sent to setup from onboarding instead of looping", async () => {
    await expect(requireSession()).rejects.toThrow("/account-setup");
  });
});

describe("requireSetupSession for everyone else", () => {
  it("sends a signed-out visitor to login", async () => {
    resolveTo({ status: "anonymous" });
    await expect(requireSetupSession()).rejects.toThrow("/login");
  });

  it("sends someone without a business to onboarding", async () => {
    resolveTo(noMembership);
    await expect(requireSetupSession()).rejects.toThrow("/onboarding");
  });

  it("sends a member with nothing to set up to the dashboard", async () => {
    resolveTo({ status: "member", user: owner });
    await expect(requireSetupSession()).rejects.toThrow("/dashboard");
  });
});
