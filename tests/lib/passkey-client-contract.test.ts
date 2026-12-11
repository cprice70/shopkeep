import { describe, expect, it } from "vitest";
import { authClient } from "@/lib/auth/client";

/**
 * The account page and login form call these by name. If an upgrade renames
 * one, this fails here and at compile time instead of at a click.
 */
describe("passkey client methods ShopKeep relies on", () => {
  it("has the passkey actions", () => {
    expect(typeof authClient.passkey.addPasskey).toBe("function");
    expect(typeof authClient.passkey.listUserPasskeys).toBe("function");
    expect(typeof authClient.passkey.deletePasskey).toBe("function");
    expect(typeof authClient.passkey.updatePasskey).toBe("function");
  });

  it("has passkey sign-in", () => {
    expect(typeof authClient.signIn.passkey).toBe("function");
  });

  it("has the hook that lists a person's passkeys", () => {
    expect(typeof authClient.useListPasskeys).toBe("function");
  });
});
