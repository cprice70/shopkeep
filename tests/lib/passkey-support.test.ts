import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanPasskeyName, isPasskeyCancel, passkeysSupported, suggestPasskeyName } from "@/lib/passkey-support";

describe("suggestPasskeyName", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15", "iPhone"],
    ["Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15", "iPad"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36", "Mac"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Windows PC"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36", "Android phone"],
    ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36", "Linux computer"],
    ["Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36", "Chromebook"],
    ["", "Passkey"],
    ["something unrecognisable", "Passkey"],
  ])("names %j as %s", (userAgent, expected) => {
    expect(suggestPasskeyName(userAgent)).toBe(expected);
  });
});

describe("cleanPasskeyName", () => {
  it("trims", () => expect(cleanPasskeyName("  Work Mac ")).toBe("Work Mac"));
  it("rejects blank", () => expect(cleanPasskeyName("   ")).toBeNull());
  it("rejects more than 60 characters", () => expect(cleanPasskeyName("x".repeat(61))).toBeNull());
  it("accepts exactly 60", () => expect(cleanPasskeyName("x".repeat(60))).toBe("x".repeat(60)));
});

describe("isPasskeyCancel", () => {
  it.each(["NotAllowedError", "AbortError"])("treats %s as a cancel", (name) => {
    expect(isPasskeyCancel(new DOMException("x", name))).toBe(true);
  });

  // From older documentation; never seen from the installed client, so not trusted to mean "cancel".
  it("does not treat AUTH_CANCELLED as a cancel", () => {
    expect(isPasskeyCancel({ code: "AUTH_CANCELLED" })).toBe(false);
  });

  // What the passkey client really returns when the browser prompt is dismissed
  // or replaced by a newer one (seen in the app, not taken from the docs).
  it.each(["ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY", "ERROR_CEREMONY_ABORTED"])("treats the browser code %s as a cancel", (code) => {
    expect(isPasskeyCancel({ code, message: "Auth cancelled", status: 400, statusText: "BAD_REQUEST" })).toBe(true);
  });

  it("does not treat a browser-side problem that needs explaining as a cancel", () => {
    expect(isPasskeyCancel({ code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED", message: "Auth cancelled" })).toBe(false);
    expect(isPasskeyCancel({ code: "ERROR_INVALID_RP_ID", message: "Auth cancelled" })).toBe(false);
  });

  it("does not treat other failures as a cancel", () => {
    expect(isPasskeyCancel(new Error("network"))).toBe(false);
    expect(isPasskeyCancel({ code: "PASSKEY_NOT_FOUND" })).toBe(false);
    expect(isPasskeyCancel(null)).toBe(false);
    expect(isPasskeyCancel(undefined)).toBe(false);
  });
});

describe("passkeysSupported", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is true when the browser has PublicKeyCredential", () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    expect(passkeysSupported()).toBe(true);
  });

  it("is false when it doesn't", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(passkeysSupported()).toBe(false);
  });
});
