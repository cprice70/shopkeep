import type { NormalizedLineItem, NormalizedOrder } from "./order-sync";
import type { WireOrder } from "./sync-service-types";
import { parseShipBy } from "./ship-by";

const SUPPORTED_CHANNELS = ["amazon", "etsy", "walmart", "shopify", "tiktok"] as const;
export type SupportedChannel = (typeof SUPPORTED_CHANNELS)[number];

export function isSupportedChannel(channel: string | null): channel is SupportedChannel {
  return channel !== null && (SUPPORTED_CHANNELS as readonly string[]).includes(channel);
}

/**
 * A numeric(10,2) column holds at most 8 integer digits before the decimal
 * point -- Postgres would otherwise reject the insert outright rather than
 * silently rounding. Checked as a string so nothing here converts a
 * marketplace total through a float.
 */
export function fitsNumeric10_2(value: string): boolean {
  const match = /^-?(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return false;
  const normalizedWhole = match[1].replace(/^0+(?=\d)/, "");
  return normalizedWhole.length <= 8;
}

/**
 * `undefined` when the event predates the field (so the stored deadline is
 * left alone), `null` when the marketplace gave none or it can't be read.
 */
function mapShipBy(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  return parseShipBy(value);
}

/**
 * Maps a sync-service order event's payload onto ShopKeep's NormalizedOrder,
 * or returns null when the order isn't representable yet.
 *
 * orders.total_price, orders.currency and order_line_items.price are all
 * NOT NULL in ShopKeep's schema. A historical event from before the sync
 * service started emitting money, or a line whose currency didn't match its
 * order, carries null there.
 * Storing a guessed number would be worse than not storing the order at
 * all, and the schema leaves no null to fall back to -- so the whole order
 * is skipped (logged and counted by the caller, not silently dropped)
 * rather than partially written. The next replay picks it up once the
 * marketplace side re-emits it whole.
 *
 * The exception is a cancelled order: Amazon nulls every item price once an
 * order is cancelled, and skipping those events left cancelled orders stuck
 * at their last pre-cancel status. A cancelled line sold nothing, so its
 * missing price is stored as zero.
 */
export function mapWireOrder(
  organizationId: string,
  channel: SupportedChannel,
  wire: WireOrder
): NormalizedOrder | null {
  if (wire.totalPrice === null || wire.currency === null) return null;
  if (!fitsNumeric10_2(wire.totalPrice)) return null;

  const lineItems: NormalizedLineItem[] = [];
  for (const line of wire.lines) {
    const price = line.price ?? (wire.cancelledAt ? "0.00" : null);
    if (price === null) return null;
    if (!fitsNumeric10_2(price)) return null;
    lineItems.push({
      sku: line.sku,
      quantity: line.quantity,
      price,
      title: line.title ?? "",
      fulfillment: line.fulfillment,
    });
  }

  return {
    organizationId,
    source: "sync_service",
    channel,
    externalOrderId: wire.externalOrderId,
    orderNumber: wire.orderNumber,
    financialStatus: wire.financialStatus,
    fulfillmentStatus: wire.fulfillmentStatus,
    totalPrice: wire.totalPrice,
    currency: wire.currency,
    orderedAt: new Date(wire.orderedAt),
    cancelledAt: wire.cancelledAt ? new Date(wire.cancelledAt) : null,
    shipBy: mapShipBy(wire.shipBy),
    lineItems,
  };
}

export interface WireCancellation {
  externalOrderId: string;
  fulfillmentStatus: string | null;
  cancelledAt: Date;
}

/**
 * The status-only part of a cancel event that mapWireOrder can't represent.
 *
 * Amazon sometimes clears the order total and currency as well as the line
 * prices once an order is cancelled, so mapWireOrder has no money to store
 * and returns null. The cancellation itself is still the one fact that
 * matters: without it the order sits in "waiting to ship" forever. Returns
 * null for anything that isn't a cancel, so a moneyless non-cancel event is
 * still skipped.
 */
export function mapWireCancellation(wire: WireOrder): WireCancellation | null {
  if (!wire.cancelledAt) return null;
  return {
    externalOrderId: wire.externalOrderId,
    fulfillmentStatus: wire.fulfillmentStatus,
    cancelledAt: new Date(wire.cancelledAt),
  };
}
