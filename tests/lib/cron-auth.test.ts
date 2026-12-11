import { describe, it, expect } from "vitest";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";

function request(authHeader?: string) {
  return new Request("http://localhost/api/cron/anything", {
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

describe("isAuthorizedCronRequest", () => {
  const secret = "test-cron-secret";

  it("accepts the bearer token built from the secret", () => {
    expect(isAuthorizedCronRequest(request(`Bearer ${secret}`), secret)).toBe(true);
  });

  it("rejects a missing authorization header", () => {
    expect(isAuthorizedCronRequest(request(), secret)).toBe(false);
  });

  it("rejects a wrong token of the same length", () => {
    expect(isAuthorizedCronRequest(request("Bearer test-cron-secreT"), secret)).toBe(false);
  });

  it("rejects a token that only starts with the secret", () => {
    expect(isAuthorizedCronRequest(request(`Bearer ${secret}-extra`), secret)).toBe(false);
  });

  it("rejects the bare secret without the Bearer scheme", () => {
    expect(isAuthorizedCronRequest(request(secret), secret)).toBe(false);
  });
});
