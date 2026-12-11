import { describe, expect, it } from "vitest";
import { authConfigFromEnv } from "@/lib/auth/env";

const SECRET = "a".repeat(32);

describe("authConfigFromEnv", () => {
  it("uses BETTER_AUTH_URL and trusts no extra origins outside previews", () => {
    expect(
      authConfigFromEnv({ BETTER_AUTH_URL: "https://shopkeep.example", BETTER_AUTH_SECRET: SECRET })
    ).toEqual({ baseURL: "https://shopkeep.example", secret: SECRET, trustedOrigins: [] });
  });

  it("ignores Vercel URLs outside preview deployments", () => {
    const config = authConfigFromEnv({
      BETTER_AUTH_URL: "https://shopkeep.example",
      BETTER_AUTH_SECRET: SECRET,
      VERCEL_ENV: "production",
      VERCEL_URL: "shopkeep-abc123.vercel.app",
      VERCEL_BRANCH_URL: "shopkeep-git-main.vercel.app",
    });
    expect(config.baseURL).toBe("https://shopkeep.example");
    expect(config.trustedOrigins).toEqual([]);
  });

  it("falls back to the branch URL on previews without BETTER_AUTH_URL", () => {
    const config = authConfigFromEnv({
      BETTER_AUTH_SECRET: SECRET,
      VERCEL_ENV: "preview",
      VERCEL_URL: "shopkeep-abc123.vercel.app",
      VERCEL_BRANCH_URL: "shopkeep-git-feature.vercel.app",
    });
    expect(config.baseURL).toBe("https://shopkeep-git-feature.vercel.app");
    expect(config.trustedOrigins).toEqual([
      "https://shopkeep-abc123.vercel.app",
      "https://shopkeep-git-feature.vercel.app",
    ]);
  });

  it("prefers BETTER_AUTH_URL on previews and still trusts the deployment URLs", () => {
    const config = authConfigFromEnv({
      BETTER_AUTH_URL: "https://preview.shopkeep.example",
      BETTER_AUTH_SECRET: SECRET,
      VERCEL_ENV: "preview",
      VERCEL_URL: "shopkeep-abc123.vercel.app",
    });
    expect(config.baseURL).toBe("https://preview.shopkeep.example");
    expect(config.trustedOrigins).toEqual(["https://shopkeep-abc123.vercel.app"]);
  });

  it("does not repeat an origin when both Vercel URLs are the same", () => {
    const config = authConfigFromEnv({
      BETTER_AUTH_SECRET: SECRET,
      VERCEL_ENV: "preview",
      VERCEL_URL: "shopkeep-git-feature.vercel.app",
      VERCEL_BRANCH_URL: "shopkeep-git-feature.vercel.app",
    });
    expect(config.trustedOrigins).toEqual(["https://shopkeep-git-feature.vercel.app"]);
  });

  it("throws when there is no base URL", () => {
    expect(() => authConfigFromEnv({ BETTER_AUTH_SECRET: SECRET })).toThrow(
      "BETTER_AUTH_URL environment variable is not set"
    );
    expect(() =>
      authConfigFromEnv({ BETTER_AUTH_SECRET: SECRET, VERCEL_ENV: "preview", VERCEL_URL: "x.vercel.app" })
    ).toThrow("BETTER_AUTH_URL environment variable is not set");
    expect(() =>
      authConfigFromEnv({
        BETTER_AUTH_SECRET: SECRET,
        VERCEL_ENV: "production",
        VERCEL_BRANCH_URL: "shopkeep-git-main.vercel.app",
      })
    ).toThrow("BETTER_AUTH_URL environment variable is not set");
  });

  it("throws when the secret is missing", () => {
    expect(() => authConfigFromEnv({ BETTER_AUTH_URL: "https://shopkeep.example" })).toThrow(
      "BETTER_AUTH_SECRET environment variable is not set"
    );
  });

  it("throws when the secret is shorter than 32 characters", () => {
    expect(() =>
      authConfigFromEnv({ BETTER_AUTH_URL: "https://shopkeep.example", BETTER_AUTH_SECRET: "a".repeat(31) })
    ).toThrow("BETTER_AUTH_SECRET must be at least 32 characters");
  });
});
