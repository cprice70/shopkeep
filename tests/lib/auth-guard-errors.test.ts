// @vitest-environment node
import { describe, expect, it } from "vitest";
import { authErrorResponse, ForbiddenError, SecondStepRequiredError, UnauthorizedError } from "@/lib/auth/guard-errors";

describe("authErrorResponse", () => {
  it("maps UnauthorizedError to a 401", async () => {
    const response = authErrorResponse(new UnauthorizedError());
    expect(response?.status).toBe(401);
    await expect(response?.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("maps ForbiddenError to a 403", async () => {
    const response = authErrorResponse(new ForbiddenError());
    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toEqual({ error: "Forbidden" });
  });

  it("maps SecondStepRequiredError to a 403 the client can act on", async () => {
    const response = authErrorResponse(new SecondStepRequiredError());
    expect(response?.status).toBe(403);
    await expect(response?.json()).resolves.toEqual({
      error: "Set up your authenticator app to continue.",
      code: "SECOND_STEP_REQUIRED",
    });
  });

  it("does not map a plain error that only mentions the code", () => {
    expect(authErrorResponse(new Error("SECOND_STEP_REQUIRED"))).toBeNull();
  });

  it("ignores other errors, even ones whose message mentions Forbidden or Unauthorized", () => {
    expect(authErrorResponse(new Error("Shopify returned 403 Forbidden"))).toBeNull();
    expect(authErrorResponse(new Error("Unauthorized"))).toBeNull();
    expect(authErrorResponse("Forbidden")).toBeNull();
  });
});
