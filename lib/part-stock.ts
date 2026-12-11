export type PartStock = "out" | "low" | "ok";

/** Used when a part has no reorder point of its own. */
const DEFAULT_REORDER_AT = 5;

/** Out at zero or below; low at or under the reorder point (5 when the part has none). */
export function partStockState(quantity: number, reorderAt?: number | null): PartStock {
  if (quantity <= 0) return "out";
  const threshold = reorderAt && reorderAt > 0 ? reorderAt : DEFAULT_REORDER_AT;
  return quantity <= threshold ? "low" : "ok";
}

export const PART_STOCK_LABEL: Record<PartStock, string> = { out: "Out of stock", low: "Low stock", ok: "In stock" };

export const PART_STOCK_TONE: Record<PartStock, "danger" | "warning" | "success"> = {
  out: "danger",
  low: "warning",
  ok: "success",
};
