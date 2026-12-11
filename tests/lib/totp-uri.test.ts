import { describe, expect, it } from "vitest";
import { secretFromTotpUri } from "@/lib/totp-uri";

describe("secretFromTotpUri", () => {
  it("returns the setup key in groups of four, for typing by hand", () => {
    expect(secretFromTotpUri("otpauth://totp/ShopKeep:pat%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=ShopKeep")).toBe(
      "JBSW Y3DP EHPK 3PXP"
    );
  });

  it("keeps a short last group", () => {
    expect(secretFromTotpUri("otpauth://totp/x?secret=ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });

  it.each(["otpauth://totp/x?issuer=ShopKeep", "not a url", ""])("returns null for %j", (uri) => {
    expect(secretFromTotpUri(uri)).toBeNull();
  });
});
