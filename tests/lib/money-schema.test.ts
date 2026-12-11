import { describe, it, expect } from "vitest";
import { moneySchema } from "@/lib/money-schema";

describe("moneySchema", () => {
  const cost = moneySchema();
  const price = moneySchema({ positive: true });

  it("keeps a decimal string as written", () => {
    expect(cost.parse("19.99")).toBe("19.99");
  });

  it("accepts a leading decimal point, which number inputs submit as typed", () => {
    expect(cost.parse(".5")).toBe(".5");
  });

  it("turns a number into a decimal string", () => {
    expect(cost.parse(19.5)).toBe("19.5");
  });

  it("accepts zero unless a positive amount is required", () => {
    expect(cost.parse("0")).toBe("0");
    expect(price.safeParse("0").success).toBe(false);
    expect(price.safeParse(0).success).toBe(false);
  });

  it("rejects a positive amount that the two-decimal column would store as zero", () => {
    expect(price.safeParse("0.001").success).toBe(false);
    expect(price.safeParse(0.004).success).toBe(false);
    expect(price.parse("0.01")).toBe("0.01");
  });

  it.each(["-5", "abc", "", " 5", "1e3", "5.", "1,000", "NaN", "Infinity"])("rejects the string %j", (value) => {
    expect(cost.safeParse(value).success).toBe(false);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("rejects the number %d", (value) => {
    expect(cost.safeParse(value).success).toBe(false);
  });

  it("rejects an amount too large for a numeric(10,2) column", () => {
    expect(cost.safeParse("100000000").success).toBe(false);
    expect(cost.safeParse(100000000).success).toBe(false);
    expect(cost.parse("99999999.99")).toBe("99999999.99");
  });

  it("rejects an amount that would round up past the column limit", () => {
    expect(cost.safeParse("99999999.999").success).toBe(false);
  });
});
