/** One order line still waiting to ship, with the names available for its SKU. */
export interface NeededLine {
  sku: string;
  quantity: number;
  lineTitle: string;
  productName: string | null;
  shopifyTitle: string | null;
}

export interface NeededItem {
  sku: string;
  name: string;
  quantity: number;
}

/**
 * Totals pending order lines per SKU, so each variant (e.g. Cedar Red & White
 * vs Tri-Color) gets its own row even when the products share a name. A row is
 * named by its Shopify listing, which carries the variant, then the product,
 * then the order line, then the SKU itself.
 */
export function sumNeededItems(lines: NeededLine[]): NeededItem[] {
  const bySku = new Map<string, { quantity: number; shopifyTitle?: string; productName?: string; lineTitle?: string }>();

  for (const line of lines) {
    const entry = bySku.get(line.sku) ?? { quantity: 0 };
    entry.quantity += line.quantity;
    entry.shopifyTitle ||= line.shopifyTitle || undefined;
    entry.productName ||= line.productName || undefined;
    entry.lineTitle ||= line.lineTitle || undefined;
    bySku.set(line.sku, entry);
  }

  return [...bySku]
    .map(([sku, entry]) => ({
      sku,
      name: entry.shopifyTitle ?? entry.productName ?? entry.lineTitle ?? sku,
      quantity: entry.quantity,
    }))
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

/**
 * A pick-list row with stock. `left` is the Shopify listing quantity, which is
 * what is left to sell: Shopify lowers it when an order is placed, so it already
 * excludes the open orders counted in `quantity`. `have` is what is on the shelf
 * for those orders, and `short` is how many must be made to fill them. All three
 * are unknown (null, null, 0) when no Shopify listing reports a quantity.
 */
export interface PickListItem extends NeededItem {
  left: number | null;
  have: number | null;
  short: number;
}

export interface OrderLines {
  orderId: string;
  lines: { sku: string; quantity: number }[];
}

export interface OrderFill {
  id: string;
  itemCount: number;
  blocked: boolean;
}

export interface NeededResponse {
  items: PickListItem[];
  orders: OrderFill[];
  /** Ids of waiting orders the marketplace ships itself (FBA and the like): nothing to pull or pack. */
  marketplaceFulfilled: string[];
  /** When a needed product's stock count last changed. */
  stockSyncedAt: string | null;
}

/**
 * Adds stock to each needed row and sorts short rows first. `leftBySku` holds
 * only SKUs with at least one reporting Shopify listing. An empty SKU never
 * matches a listing.
 */
export function addStock(items: NeededItem[], leftBySku: ReadonlyMap<string, number>): PickListItem[] {
  return items
    .map((item): PickListItem => {
      const left = item.sku ? leftBySku.get(item.sku) ?? null : null;
      const have = left === null ? null : Math.max(0, item.quantity + left);
      const short = have === null ? 0 : Math.max(0, item.quantity - have);
      return { ...item, left, have, short };
    })
    .sort((a, b) => b.short - a.short || b.quantity - a.quantity || a.name.localeCompare(b.name));
}

export function summarizeShortfall(items: PickListItem[]): { shortItems: number; unitsToPrint: number } {
  const short = items.filter((item) => item.short > 0);
  return { shortItems: short.length, unitsToPrint: short.reduce((sum, item) => sum + item.short, 0) };
}

/** Units per order, and whether the order holds a SKU there is not enough stock for. */
export function fillByOrder(orders: OrderLines[], items: PickListItem[]): OrderFill[] {
  const shortSkus = new Set(items.filter((item) => item.short > 0).map((item) => item.sku));
  return orders.map((order) => ({
    id: order.orderId,
    itemCount: order.lines.reduce((sum, line) => sum + line.quantity, 0),
    blocked: order.lines.some((line) => shortSkus.has(line.sku)),
  }));
}
