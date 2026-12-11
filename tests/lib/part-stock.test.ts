import { describe, expect, it } from "vitest";
import { PART_STOCK_LABEL, PART_STOCK_TONE, partStockState } from "@/lib/part-stock";

describe("partStockState", () => {
  it.each([
    [0, 50, "out"], [-2, 0, "out"], [2, 3, "low"], [3, 3, "low"], [4, 3, "ok"],
    [5, 0, "low"], [5, null, "low"], [5, undefined, "low"], [6, 0, "ok"],
  ])("quantity %s with reorder point %s is %s", (quantity, reorderAt, state) =>
    expect(partStockState(quantity, reorderAt)).toBe(state));
  it("has a label and tone for each state", () => {
    expect(PART_STOCK_LABEL).toEqual({ out: "Out of stock", low: "Low stock", ok: "In stock" });
    expect(PART_STOCK_TONE).toEqual({ out: "danger", low: "warning", ok: "success" });
  });
});
