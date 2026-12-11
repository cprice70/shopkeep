import { describe, expect, it } from "vitest";
import { resetLoginUrl } from "@/lib/auth/reset-login-url";

describe("resetLoginUrl", () => {
  it("builds the sign-in link from the app's address", () => {
    expect(resetLoginUrl("https://app.example.com")).toBe("https://app.example.com/login");
    expect(resetLoginUrl("https://app.example.com/")).toBe("https://app.example.com/login");
  });

  it("says the setting is missing", () => {
    expect(() => resetLoginUrl(undefined)).toThrow("BETTER_AUTH_URL is not set");
    expect(() => resetLoginUrl("  ")).toThrow("BETTER_AUTH_URL is not set");
  });

  it("refuses a value that is not a web address, without echoing it", () => {
    for (const bad of ["[SENSITIVE]", "app.example.com", "ftp://app.example.com"]) {
      expect(() => resetLoginUrl(bad)).toThrow("BETTER_AUTH_URL is not a valid http(s) address");
      expect(() => resetLoginUrl(bad)).not.toThrow(bad);
    }
  });
});
