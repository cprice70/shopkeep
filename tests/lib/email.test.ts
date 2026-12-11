// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import {
  emailTransportFromEnv,
  invitationEmail,
  logTransport,
  passwordResetEmail,
  resendTransport,
  smtpOptionsFromUrl,
  verificationEmail,
} from "@/lib/email";

describe("smtpOptionsFromUrl", () => {
  it("parses smtp:// without auth", () => {
    expect(smtpOptionsFromUrl("smtp://localhost:1025")).toMatchObject({
      host: "localhost",
      port: 1025,
      secure: false,
      auth: undefined,
    });
  });

  it("parses smtps:// with encoded credentials and default port", () => {
    expect(smtpOptionsFromUrl("smtps://user%40x.com:p%40ss@smtp.example.com")).toMatchObject({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      auth: { user: "user@x.com", pass: "p@ss" },
    });
  });

  it("rejects other protocols", () => {
    expect(() => smtpOptionsFromUrl("http://localhost")).toThrow(/smtp:\/\//);
  });

  it("throws a safe error for a malformed URL, without leaking the password", () => {
    let error: unknown;
    try {
      smtpOptionsFromUrl("smtp://user:secretpass@host:notaport");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("SMTP_URL is not a valid URL");
    expect((error as Error).message).not.toContain("secretpass");
  });

  it("requires TLS for a non-secure SMTP connection to a remote host", () => {
    expect(smtpOptionsFromUrl("smtp://user:pass@smtp.example.com")).toMatchObject({ requireTLS: true });
  });

  it("does not require TLS for a non-secure SMTP connection to localhost", () => {
    expect(smtpOptionsFromUrl("smtp://localhost:1025")).toMatchObject({ requireTLS: false });
  });
});

describe("emailTransportFromEnv", () => {
  it("prefers Resend when RESEND_API_KEY is set", () => {
    const t = emailTransportFromEnv({ RESEND_API_KEY: "re_123", SMTP_URL: "smtp://localhost:1025", EMAIL_FROM: "a@b.co" });
    expect(t.name).toBe("resend");
  });

  it("uses SMTP when only SMTP_URL is set", () => {
    const t = emailTransportFromEnv({ SMTP_URL: "smtp://localhost:1025", EMAIL_FROM: "a@b.co" });
    expect(t.name).toBe("smtp");
  });

  it("falls back to log when nothing is set", () => {
    expect(emailTransportFromEnv({}).name).toBe("log");
  });

  it("requires EMAIL_FROM for real transports", () => {
    expect(() => emailTransportFromEnv({ SMTP_URL: "smtp://localhost:1025" })).toThrow(/EMAIL_FROM/);
  });

  it("throws in production when nothing is configured", () => {
    expect(() => emailTransportFromEnv({ VERCEL_ENV: "production" })).toThrow(
      /Email is not configured: set RESEND_API_KEY or SMTP_URL, and EMAIL_FROM/
    );
  });

  it("falls back to log outside production when nothing is configured", () => {
    expect(emailTransportFromEnv({ VERCEL_ENV: "preview" }).name).toBe("log");
  });

  it("includes the body on preview deploys, so verification links are visible", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const t = emailTransportFromEnv({ VERCEL_ENV: "preview" });
      await t.send({ to: "a@b.co", subject: "Reset your password", text: "reset-password/super-secret-token" });
      expect(spy.mock.calls.flat().join("\n")).toContain("reset-password/super-secret-token");
    } finally {
      spy.mockRestore();
    }
  });

  it("includes the body when VERCEL_ENV is unset and NODE_ENV isn't production", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const t = emailTransportFromEnv({});
      await t.send({ to: "a@b.co", subject: "Reset your password", text: "reset-password/super-secret-token" });
      expect(spy.mock.calls.flat().join("\n")).toContain("reset-password/super-secret-token");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("logTransport", () => {
  it("omits the message body when includeBody is false", async () => {
    const lines: string[] = [];
    const t = logTransport((line) => lines.push(line), false);
    await t.send({ to: "a@b.co", subject: "Reset your password", text: "reset-password/super-secret-token" });
    const output = lines.join("\n");
    expect(output).toContain("a@b.co");
    expect(output).toContain("Reset your password");
    expect(output).not.toContain("reset-password/super-secret-token");
  });

  it("includes the message body when includeBody is true", async () => {
    const lines: string[] = [];
    const t = logTransport((line) => lines.push(line), true);
    await t.send({ to: "a@b.co", subject: "Reset your password", text: "reset-password/super-secret-token" });
    expect(lines.join("\n")).toContain("reset-password/super-secret-token");
  });
});

describe("resendTransport", () => {
  it("posts to the Resend API and returns the message id", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }));
    const t = resendTransport({ apiKey: "re_123", from: "a@b.co", fetch: fetchMock as unknown as typeof fetch });
    const result = await t.send({ to: "x@y.co", subject: "Hi", text: "Body" });
    expect(result).toEqual({ id: "msg_1" });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ from: "a@b.co", to: ["x@y.co"], subject: "Hi" });
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer re_123");
  });

  it("throws EmailDeliveryError on a non-2xx response", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "domain not verified" }), { status: 403 }));
    const t = resendTransport({ apiKey: "re_123", from: "a@b.co", fetch: fetchMock as unknown as typeof fetch });
    await expect(t.send({ to: "x@y.co", subject: "Hi", text: "Body" })).rejects.toThrow(/403.*domain not verified/);
  });

  it("throws EmailDeliveryError when the network request fails", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    const t = resendTransport({ apiKey: "re_123", from: "a@b.co", fetch: fetchMock as unknown as typeof fetch });
    await expect(t.send({ to: "x@y.co", subject: "Hi", text: "Body" })).rejects.toThrow(/Couldn't reach Resend/);
  });
});

describe("templates", () => {
  it("builds an invitation email with the accept link and escapes HTML", () => {
    const m = invitationEmail({
      to: "staff@example.com",
      invitationId: "inv_1",
      inviterName: "Pat <Owner>",
      organizationName: "Acme & Co",
      acceptUrl: "http://localhost:3000/accept-invitation/inv_1",
      expiresInDays: 7,
    });
    expect(m.subject).toBe("Join Acme & Co on ShopKeep");
    expect(m.text).toContain("http://localhost:3000/accept-invitation/inv_1");
    expect(m.html).toContain("Pat &lt;Owner&gt;");
    expect(m.html).toContain("Acme &amp; Co");
  });

  it("builds a verification email", () => {
    const m = verificationEmail({ to: "a@b.co", name: "Ann", url: "http://localhost:3000/api/auth/verify-email?token=t" });
    expect(m.subject).toBe("Verify your email for ShopKeep");
    expect(m.text).toContain("verify-email?token=t");
  });

  it("builds a password reset email", () => {
    const m = passwordResetEmail({ to: "a@b.co", name: "Ann", url: "http://localhost:3000/api/auth/reset-password/t" });
    expect(m.subject).toBe("Reset your ShopKeep password");
    expect(m.text).toContain("reset-password/t");
  });

  it("rejects a non-http(s) url", () => {
    expect(() => verificationEmail({ to: "a@b.co", name: "Ann", url: "javascript:alert(1)" })).toThrow(
      /http or https/
    );
  });
});

describe("account security notices", () => {
  it("tells the person their authenticator app was turned off and what to do if it wasn't them", async () => {
    const { secondStepTurnedOffEmail } = await import("@/lib/email");
    const message = secondStepTurnedOffEmail({
      to: "owner@example.com",
      name: "Pat <b>",
      accountUrl: "https://app.example.com/dashboard/account",
      at: new Date("2026-11-22T15:45:00Z"),
    });
    expect(message.text).toContain("on Nov 22, 2026, 3:45 PM UTC");
    expect(message.to).toBe("owner@example.com");
    expect(message.subject).toBe("Your authenticator app was turned off");
    expect(message.text).toContain("authenticator app was turned off");
    expect(message.text).toContain("https://app.example.com/dashboard/account");
    expect(message.text).toContain("If this wasn't you");
    expect(message.html).toContain("Pat &lt;b&gt;");
    expect(message.html).not.toContain("Pat <b>");
  });

  it("tells the person support reset their sign-in and what was removed", async () => {
    const { accountResetEmail } = await import("@/lib/email");
    const message = accountResetEmail({
      to: "owner@example.com",
      name: "Pat",
      loginUrl: "https://app.example.com/login",
      at: new Date("2026-11-22T15:45:00Z"),
    });
    expect(message.text).toContain("on Nov 22, 2026, 3:45 PM UTC");
    expect(message.subject).toBe("Your ShopKeep sign-in was reset");
    expect(message.text).toContain("authenticator app, backup codes and passkeys were removed");
    expect(message.text).toContain("Your password is unchanged");
    expect(message.text).toContain("https://app.example.com/login");
    expect(message.text).toContain("If this wasn't you");
  });
});
