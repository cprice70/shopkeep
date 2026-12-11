import { describe, it, expect } from "vitest";
import { organizationSlug } from "@/lib/organization-slug";

describe("organizationSlug", () => {
  it("lowercases, hyphenates and appends the suffix", () => {
    expect(organizationSlug("Acme & Co. Goods", "a1b2c3")).toBe("acme-co-goods-a1b2c3");
  });

  it("trims leading and trailing separators and caps the base at 40 characters", () => {
    expect(organizationSlug("  --Hello--  ", "x")).toBe("hello-x");
    expect(organizationSlug("a".repeat(60), "x")).toBe(`${"a".repeat(40)}-x`);
  });

  it("uses 'shop' when the name has no usable characters", () => {
    expect(organizationSlug("!!!", "x")).toBe("shop-x");
  });
});
