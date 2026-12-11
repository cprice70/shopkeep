// @vitest-environment node
import { describe, expect, it } from "vitest";
import { securityHeaders } from "@/lib/security-headers";

function header(headers: { key: string; value: string }[], key: string): string | undefined {
  return headers.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;
}

function directives(policy: string | undefined): Record<string, string> {
  const entries = (policy ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, ...values] = part.split(/\s+/);
      return [name, values.join(" ")] as const;
    });
  return Object.fromEntries(entries);
}

describe("securityHeaders", () => {
  const production = securityHeaders({ isDev: false });
  const development = securityHeaders({ isDev: true });

  it("stops browsers from guessing content types", () => {
    expect(header(production, "X-Content-Type-Options")).toBe("nosniff");
  });

  it("forbids framing the app, for old browsers and current ones", () => {
    expect(header(production, "X-Frame-Options")).toBe("DENY");
    expect(directives(header(production, "Content-Security-Policy"))["frame-ancestors"]).toBe("'none'");
  });

  it("keeps full URLs out of referrers sent to other sites", () => {
    expect(header(production, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("tells browsers to use HTTPS for two years in production only", () => {
    expect(header(production, "Strict-Transport-Security")).toBe("max-age=63072000");
    expect(header(development, "Strict-Transport-Security")).toBeUndefined();
  });

  it("turns off device features the app never uses", () => {
    const policy = header(production, "Permissions-Policy");
    expect(policy).toContain("camera=()");
    expect(policy).toContain("microphone=()");
    expect(policy).toContain("geolocation=()");
  });

  it("leaves passkey prompts allowed", () => {
    expect(header(production, "Permissions-Policy")).not.toContain("publickey-credentials");
  });

  it("enforces only directives that cannot block the app's own scripts or styles", () => {
    const enforced = directives(header(production, "Content-Security-Policy"));
    expect(Object.keys(enforced).sort()).toEqual(["base-uri", "form-action", "frame-ancestors", "object-src"]);
    expect(enforced["base-uri"]).toBe("'self'");
    expect(enforced["form-action"]).toBe("'self'");
    expect(enforced["object-src"]).toBe("'none'");
  });

  it("trials the full content policy in report-only mode", () => {
    const trial = directives(header(production, "Content-Security-Policy-Report-Only"));
    expect(trial["default-src"]).toBe("'self'");
    expect(trial["connect-src"]).toBe("'self'");
    expect(trial["script-src"]).toContain("'self'");
  });

  it("allows eval in the trial policy only in development, where React needs it", () => {
    const trial = (headers: typeof production) =>
      directives(header(headers, "Content-Security-Policy-Report-Only"))["script-src"];
    expect(trial(development)).toContain("'unsafe-eval'");
    expect(trial(production)).not.toContain("'unsafe-eval'");
  });
});
