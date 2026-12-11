// @vitest-environment node
import { passkey } from "@better-auth/passkey";
import { describe, expect, it } from "vitest";

/**
 * lib/auth/errors.ts maps these codes to messages. If an upgrade renames one,
 * this fails here instead of a person seeing a raw library message.
 */
describe("passkey plugin error codes ShopKeep relies on", () => {
  const codes = Object.keys(passkey().$ERROR_CODES ?? {});

  it.each(["PASSKEY_NOT_FOUND", "AUTHENTICATION_FAILED", "FAILED_TO_VERIFY_REGISTRATION"])("still defines %s", (code) => {
    expect(codes).toContain(code);
  });
});
