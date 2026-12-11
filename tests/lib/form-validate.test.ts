import { describe, expect, it } from "vitest";
import { isMoney, isWholeNumber } from "@/lib/form-validate";

describe("isMoney", () => {
  it.each(["14.50", "14", " 0.08 ", "1000.5"])("accepts %s", (v) => expect(isMoney(v)).toBe(true));
  it.each(["", "$14.50", "14,50", "abc", "-1", "1.234", "1e3", "."])("rejects %s", (v) => expect(isMoney(v)).toBe(false));
});
describe("isWholeNumber", () => {
  it.each(["0", "5", " 12 "])("accepts %s", (v) => expect(isWholeNumber(v)).toBe(true));
  it.each(["", "2.5", "-1", "abc", "1e3"])("rejects %s", (v) => expect(isWholeNumber(v)).toBe(false));
});
