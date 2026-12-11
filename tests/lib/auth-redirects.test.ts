import { describe, it, expect } from "vitest";
import { authErrorMessage } from "@/lib/auth/errors";
import { isPublicPath, safeNext } from "@/lib/auth/redirects";

const resolvesOnSite = (path: string) => new URL(path, "https://shop.example").origin === "https://shop.example";

describe("safeNext", () => {
  it("keeps same-site relative paths", () => {
    expect(safeNext("/accept-invitation/abc")).toBe("/accept-invitation/abc");
    expect(safeNext(["/dashboard/orders?x=1"])).toBe("/dashboard/orders?x=1");
  });

  it("falls back for missing, absolute or protocol-relative values", () => {
    expect(safeNext(undefined)).toBe("/dashboard");
    expect(safeNext(null)).toBe("/dashboard");
    expect(safeNext("https://evil.example")).toBe("/dashboard");
    expect(safeNext("//evil.example")).toBe("/dashboard");
    expect(safeNext("/\\evil.example")).toBe("/dashboard");
    expect(safeNext("dashboard", "/login")).toBe("/login");
  });

  it("never resolves off-origin, however the attack is encoded", () => {
    const controlCharAttacks = ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example", "/\\evil.example"];
    const otherAttacks = ["/%2F%2Fevil.example", "//evil.example"];

    for (const value of [...controlCharAttacks, ...otherAttacks]) {
      expect(resolvesOnSite(safeNext(value)), value).toBe(true);
    }

    for (const value of controlCharAttacks) {
      expect(safeNext(value), value).toBe("/dashboard");
    }
  });

  it("rejects a raw space", () => {
    expect(safeNext("/dash board")).toBe("/dashboard");
  });

  it("preserves path, query and hash exactly", () => {
    expect(safeNext("/dashboard/orders?x=1#top")).toBe("/dashboard/orders?x=1#top");
  });
});

describe("isPublicPath", () => {
  it("allows auth pages, auth API, webhooks and cron", () => {
    for (const path of [
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
      "/accept-invitation/abc",
      "/api/auth/sign-in/email",
      "/api/webhooks/shopify",
      "/api/cron/sync",
      "/login/",
      "/api/webhooks",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("protects everything else, including look-alike prefixes", () => {
    for (const path of ["/", "/dashboard", "/onboarding", "/api/products", "/login-help", "/api/authx"]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });
});

describe("authErrorMessage", () => {
  it("maps known Better Auth errors to friendly text", () => {
    expect(authErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }, "x")).toBe("Invalid email or password");
    expect(authErrorMessage({ code: "EMAIL_NOT_VERIFIED", status: 403 }, "x")).toBe(
      "Verify your email before signing in."
    );
    expect(authErrorMessage({ code: "PASSWORD_TOO_SHORT", status: 400 }, "x")).toBe(
      "Password must be at least 12 characters"
    );
    expect(authErrorMessage({ status: 429 }, "x")).toBe("Too many attempts, try again shortly");
    expect(authErrorMessage({ code: "INVALID_TOKEN", status: 400 }, "x")).toBe(
      "This reset link is invalid or has expired."
    );
  });

  it("falls back to the error message, then the fallback", () => {
    expect(authErrorMessage({ message: "Something specific" }, "Fallback")).toBe("Something specific");
    expect(authErrorMessage({}, "Fallback")).toBe("Fallback");
    expect(authErrorMessage(null, "Fallback")).toBe("Fallback");
  });
});

describe("second sign-in step paths", () => {
  it("lets the code screen load before there is a session", () => {
    expect(isPublicPath("/second-step")).toBe(true);
  });

  it("keeps authenticator setup behind a session", () => {
    expect(isPublicPath("/account-setup")).toBe(false);
  });
});
