import { describe, expect, it } from "vitest";
import { authErrorMessage } from "@/lib/auth/errors";

describe("authErrorMessage for passkeys", () => {
  it.each([
    ["SESSION_NOT_FRESH", "Sign in again to change your passkeys."],
    ["PASSKEY_NOT_FOUND", "That passkey is no longer registered to an account. Sign in with your password."],
    ["AUTHENTICATION_FAILED", "Couldn't sign in with that passkey. Try again or use your password."],
    ["FAILED_TO_VERIFY_REGISTRATION", "Couldn't add that passkey. Try again."],
    ["INVALID_PASSKEY_NAME", "Enter a name up to 60 characters."],
    ["INVALID_CODE", "That code didn't work. Check the app and try again."],
    ["INVALID_BACKUP_CODE", "That backup code didn't work. Each one works once."],
    ["ACCOUNT_TEMPORARILY_LOCKED", "Too many wrong codes. Wait 15 minutes and try again."],
    ["INVALID_TWO_FACTOR_COOKIE", "Sign in with your password again to continue."],
    ["OWNER_SECOND_STEP_REQUIRED", "Owners must keep this on."],
    ["INVALID_PASSWORD", "That password isn't right."],
  ])("explains %s", (code, message) => {
    expect(authErrorMessage({ code, message: "raw library text" }, "fallback")).toBe(message);
  });

  it.each([
    ["ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED", "This device already has a passkey for your account."],
    ["ERROR_INVALID_DOMAIN", "Passkeys aren't available at this web address."],
    ["ERROR_INVALID_RP_ID", "Passkeys aren't available at this web address."],
  ])("explains the browser-side problem %s", (code, message) => {
    expect(authErrorMessage({ code, message: "Auth cancelled" }, "fallback")).toBe(message);
  });

  it("never shows the library's 'Auth cancelled' for a browser-side problem it has no words for", () => {
    expect(authErrorMessage({ code: "ERROR_MISSING_BROWSER_API", message: "Auth cancelled" }, "fallback")).toBe("fallback");
  });

  it("falls back to the library's message for a code it doesn't know", () => {
    expect(authErrorMessage({ code: "SOMETHING_NEW", message: "raw library text" }, "fallback")).toBe("raw library text");
  });

  it("uses the fallback when there is nothing else", () => {
    expect(authErrorMessage({}, "fallback")).toBe("fallback");
  });
});
