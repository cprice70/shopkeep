import { db } from "@/lib/db";
import { orders, channelEnum } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { upsertNormalizedOrder, type NormalizedOrder } from "@/lib/order-sync";
import { loadOrderOwnership } from "@/lib/order-ownership";
import {
  fetchShipStationOrdersSince,
  ORDER_SYNC_START_DATE,
  type ShipStationOrder,
} from "@/lib/shipstation-client";
import { parseShipStationDate } from "@/lib/shipstation-time";

type Channel = (typeof channelEnum.enumValues)[number];

// A ShipStation order's advancedOptions.source names the marketplace it
// came from (e.g. "amazon", "ebay", "etsy") when ShipStation imported it
// from a connected selling channel. Manually created orders, or channels
// ShipStation doesn't tag with a recognized name, have no marketplace
// signal — fall back to "shipstation" itself, the same way an
// unrecognized Shopify order falls back to "shopify".
const CHANNEL_KEYWORDS: Partial<Record<Channel, string>> = {
  amazon: "amazon",
  etsy: "etsy",
  walmart: "walmart",
  tiktok: "tiktok",
};

export function resolveShipStationOrderChannel(shipStationOrder: ShipStationOrder): Channel {
  const source = shipStationOrder.advancedOptions?.source ?? "";
  const haystack = source.toLowerCase();

  for (const [channel, keyword] of Object.entries(CHANNEL_KEYWORDS)) {
    if (haystack.includes(keyword)) {
      return channel as Channel;
    }
  }

  console.error("Could not determine marketplace channel for order, defaulting to shipstation", {
    externalOrderId: String(shipStationOrder.orderId),
    source: shipStationOrder.advancedOptions?.source ?? null,
  });
  return "shipstation";
}

// `fulfillmentStatus` is a shared column: existing code (the dashboard's
// waiting-to-ship list and status labels) checks for the literal
// string "fulfilled" — Shopify's own vocabulary for "done". ShipStation's
// orderStatus never uses that word; its equivalent is "shipped". Map that
// one value so a completed ShipStation order reads as done everywhere the
// rest of the app already knows how to check for it; every other
// ShipStation status (awaiting_shipment, awaiting_payment, on_hold,
// pending_fulfillment) doesn't collide with Shopify's vocabulary, so it's
// left as ShipStation's raw value — still informative on the order detail
// page, and never mistaken for "fulfilled".
function mapShipStationFulfillmentStatus(orderStatus: string): string {
  if (orderStatus === "shipped") {
    return "fulfilled";
  }
  return orderStatus;
}

// Both are Pacific wall time with no offset (lib/shipstation-time.ts).
// ShipStation has no distinct cancellation date; `modifyDate` stands in.
function shipStationOrderTimestamps(shipStationOrder: ShipStationOrder): {
  orderedAt: Date;
  cancelledAt: Date | null;
} {
  return {
    orderedAt: parseShipStationDate(shipStationOrder.orderDate),
    cancelledAt:
      shipStationOrder.orderStatus === "cancelled" ? parseShipStationDate(shipStationOrder.modifyDate) : null,
  };
}

/**
 * Map a ShipStation order onto the shared NormalizedOrder shape and
 * upsert it. ShipStation's V1 API doesn't expose a currency code (its
 * orders API is US-centric) or a separate payment/financial status — only
 * `orderStatus`, which conflates fulfillment and payment state — so
 * `financialStatus` is left null. `cancelledAt` isn't a distinct field
 * either; ShipStation signals cancellation via `orderStatus: "cancelled"`,
 * so `modifyDate` (the last time the order changed) is used as the
 * cancellation timestamp.
 *
 * An order is dropped when another source owns its channel
 * (lib/order-ownership.ts) -- e.g. Etsy after it has been cut over to the
 * sync service -- so the same marketplace order isn't stored twice.
 */
export async function syncShipStationOrder(
  organizationId: string,
  shipStationOrder: ShipStationOrder
): Promise<void> {
  const channel = resolveShipStationOrderChannel(shipStationOrder);
  const ownerOf = await loadOrderOwnership(organizationId);
  if (ownerOf(channel) !== "shipstation") {
    return;
  }

  const normalizedOrder: NormalizedOrder = {
    organizationId,
    source: "shipstation",
    channel,
    externalOrderId: String(shipStationOrder.orderId),
    orderNumber: shipStationOrder.orderNumber,
    financialStatus: null,
    fulfillmentStatus: mapShipStationFulfillmentStatus(shipStationOrder.orderStatus),
    totalPrice: shipStationOrder.orderTotal.toFixed(2),
    currency: "USD",
    ...shipStationOrderTimestamps(shipStationOrder),
    lineItems: shipStationOrder.items.map((item) => ({
      sku: item.sku,
      quantity: item.quantity,
      price: item.unitPrice.toFixed(2),
      title: item.name,
    })),
  };

  await upsertNormalizedOrder(normalizedOrder);
}

/**
 * One-time repair for ShipStation orders synced before `syncShipStationOrder`
 * mapped `orderStatus: "shipped"` to `fulfillmentStatus: "fulfilled"` —
 * those rows still hold the raw "shipped" value, which the app's shared
 * status logic (the dashboard's waiting-to-ship list and status labels)
 * never recognizes as done. Re-fetches orders and corrects
 * `fulfillmentStatus` on existing rows in place (looked up by
 * organizationId + `source: "shipstation"` + externalOrderId, since a
 * ShipStation order's numeric id isn't unique across sources) — like
 * Shopify's `backfillOrderChannels`, this never touches line items and is
 * safe to run more than once.
 */
export async function backfillFulfillmentStatus(
  organizationId: string,
  apiKey: string,
  apiSecret: string
): Promise<{ checked: number; updated: number }> {
  const shipStationOrders = await fetchShipStationOrdersSince(apiKey, apiSecret, ORDER_SYNC_START_DATE);

  let updated = 0;

  for (const shipStationOrder of shipStationOrders) {
    const resolvedFulfillmentStatus = mapShipStationFulfillmentStatus(shipStationOrder.orderStatus);

    const existingOrder = await db.query.orders.findFirst({
      where: and(
        eq(orders.organizationId, organizationId),
        eq(orders.source, "shipstation"),
        eq(orders.externalOrderId, String(shipStationOrder.orderId))
      ),
    });

    if (existingOrder && existingOrder.fulfillmentStatus !== resolvedFulfillmentStatus) {
      await db
        .update(orders)
        .set({ fulfillmentStatus: resolvedFulfillmentStatus })
        .where(eq(orders.id, existingOrder.id));
      updated += 1;
    }
  }

  return { checked: shipStationOrders.length, updated };
}

export interface OrderTimestampChange {
  orderNumber: string;
  externalOrderId: string;
  orderedAtBefore: Date;
  orderedAtAfter: Date;
  cancelledAtBefore: Date | null;
  cancelledAtAfter: Date | null;
}

function sameInstant(a: Date | null, b: Date | null): boolean {
  return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}

/**
 * One-time repair for ShipStation orders synced while `orderDate` and
 * `modifyDate` were read as UTC instead of US Pacific time, which stored
 * `orderedAt` (and `cancelledAt`) 7-8 hours early. Re-fetches orders and
 * recomputes both timestamps the way `syncShipStationOrder` now does, on
 * rows looked up by organizationId + `source: "shipstation"` +
 * externalOrderId. Rows already holding the recomputed values are left
 * alone, so it is safe to run more than once. Nothing is written unless
 * `confirm` is set; the result lists every change either way.
 */
export async function repairOrderTimestamps(
  organizationId: string,
  apiKey: string,
  apiSecret: string,
  { confirm }: { confirm: boolean }
): Promise<{ checked: number; applied: boolean; changes: OrderTimestampChange[] }> {
  const shipStationOrders = await fetchShipStationOrdersSince(apiKey, apiSecret, ORDER_SYNC_START_DATE);

  const changes: OrderTimestampChange[] = [];

  for (const shipStationOrder of shipStationOrders) {
    const existingOrder = await db.query.orders.findFirst({
      where: and(
        eq(orders.organizationId, organizationId),
        eq(orders.source, "shipstation"),
        eq(orders.externalOrderId, String(shipStationOrder.orderId))
      ),
    });

    if (!existingOrder) {
      continue;
    }

    const { orderedAt, cancelledAt } = shipStationOrderTimestamps(shipStationOrder);
    if (sameInstant(existingOrder.orderedAt, orderedAt) && sameInstant(existingOrder.cancelledAt, cancelledAt)) {
      continue;
    }

    changes.push({
      orderNumber: existingOrder.orderNumber,
      externalOrderId: String(shipStationOrder.orderId),
      orderedAtBefore: existingOrder.orderedAt,
      orderedAtAfter: orderedAt,
      cancelledAtBefore: existingOrder.cancelledAt,
      cancelledAtAfter: cancelledAt,
    });

    if (confirm) {
      await db.update(orders).set({ orderedAt, cancelledAt }).where(eq(orders.id, existingOrder.id));
    }
  }

  return { checked: shipStationOrders.length, applied: confirm, changes };
}
