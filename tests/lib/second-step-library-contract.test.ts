// @vitest-environment node
import { twoFactorClient } from "better-auth/client/plugins";
import { twoFactor } from "better-auth/plugins";
import { describe, expect, it } from "vitest";

/**
 * lib/auth/errors.ts maps these codes to messages. If an upgrade renames one,
 * this fails here instead of a person seeing a raw library message.
 */
describe("authenticator plugin pieces ShopKeep relies on", () => {
  const codes = Object.keys(twoFactor().$ERROR_CODES ?? {});

  it("exports the server and client plugins", () => {
    expect(typeof twoFactor).toBe("function");
    expect(typeof twoFactorClient).toBe("function");
  });

  it.each(["INVALID_CODE", "INVALID_BACKUP_CODE", "ACCOUNT_TEMPORARILY_LOCKED", "INVALID_TWO_FACTOR_COOKIE", "TOTP_ALREADY_ENABLED"])(
    "still defines %s",
    (code) => {
      expect(codes, `library codes: ${codes.join(", ")}`).toContain(code);
    }
  );

});
