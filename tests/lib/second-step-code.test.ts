import { describe, expect, it } from "vitest";
import { cleanCode, hasPendingSecondStep, isAuthenticatorCode } from "@/lib/second-step-code";

describe("cleanCode", () => {
  it.each([
    ["123 456", "123456"],
    ["12-34-56", "123456"],
    [" 123456 ", "123456"],
    ["abcd-efgh", "abcdefgh"],
  ])("turns %j into %j", (input, expected) => {
    expect(cleanCode(input)).toBe(expected);
  });
});

describe("isAuthenticatorCode", () => {
  it("accepts six digits, however they were spaced", () => {
    expect(isAuthenticatorCode("123456")).toBe(true);
    expect(isAuthenticatorCode("123 456")).toBe(true);
  });

  it.each(["12345", "1234567", "12345a", "", "      "])("rejects %j", (input) => {
    expect(isAuthenticatorCode(input)).toBe(false);
  });
});

describe("hasPendingSecondStep", () => {
  it("is true when the sign-in that is waiting for a code left its cookie", () => {
    expect(hasPendingSecondStep(["better-auth.two_factor", "theme"])).toBe(true);
    expect(hasPendingSecondStep(["__Secure-better-auth.two_factor"])).toBe(true);
  });

  it("is false without it, including when only a trusted-device cookie is present", () => {
    expect(hasPendingSecondStep(["better-auth.session_token"])).toBe(false);
    expect(hasPendingSecondStep(["better-auth.trust_device"])).toBe(false);
    expect(hasPendingSecondStep([])).toBe(false);
  });
});
