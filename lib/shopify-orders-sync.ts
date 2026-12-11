import { db } from "@/lib/db";
import { orders, channelEnum } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import {
  fetchShopifyOrdersSince,
  ORDER_SYNC_START_DATE,
  type ShopifyOrder,
} from "@/lib/shopify-client";
import { upsertNormalizedOrder, type NormalizedOrder } from "@/lib/order-sync";

type Channel = (typeof channelEnum.enumValues)[number];

// Orders placed on Amazon/Etsy/etc. still arrive through Shopify's Order
// API (via whatever channel app synced them into the store), so the only
// signals available to tell them apart from a native Shopify order are
// `source_name` and `tags` — match known marketplace keywords against
// both and fall back to "shopify" (logged) when neither matches.
const CHANNEL_KEYWORDS: Partial<Record<Channel, string>> = {
  amazon: "amazon",
  etsy: "etsy",
  walmart: "walmart",
  tiktok: "tiktok",
};

export function resolveOrderChannel(shopifyOrder: ShopifyOrder): Channel {
  const haystack = `${shopifyOrder.source_name ?? ""} ${shopifyOrder.tags ?? ""}`.toLowerCase();

  for (const [channel, keyword] of Object.entries(CHANNEL_KEYWORDS)) {
    if (haystack.includes(keyword)) {
      return channel as Channel;
    }
  }

  console.error("Could not determine marketplace channel for order, defaulting to shopify", {
    externalOrderId: String(shopifyOrder.id),
    source_name: shopifyOrder.source_name,
    tags: shopifyOrder.tags,
  });
  return "shopify";
}

/**
 * Map a Shopify order onto the shared NormalizedOrder shape and upsert it.
 */
export async function syncShopifyOrder(
  organizationId: string,
  shopifyOrder: ShopifyOrder
): Promise<void> {
  const channel = resolveOrderChannel(shopifyOrder);

  const normalizedOrder: NormalizedOrder = {
    organizationId,
    source: "shopify",
    channel,
    externalOrderId: String(shopifyOrder.id),
    orderNumber: String(shopifyOrder.order_number),
    financialStatus: shopifyOrder.financial_status,
    fulfillmentStatus: shopifyOrder.fulfillment_status,
    totalPrice: shopifyOrder.total_price,
    currency: shopifyOrder.currency,
    orderedAt: new Date(shopifyOrder.created_at),
    cancelledAt: shopifyOrder.cancelled_at ? new Date(shopifyOrder.cancelled_at) : null,
    lineItems: shopifyOrder.line_items.map((lineItem) => ({
      sku: lineItem.sku,
      quantity: lineItem.quantity,
      price: lineItem.price,
      title: lineItem.title,
    })),
  };

  await upsertNormalizedOrder(normalizedOrder);
}

/**
 * One-time repair for orders synced before `resolveOrderChannel` existed,
 * when every order was written with `channel: "shopify"` regardless of its
 * real marketplace. Re-fetches orders and corrects the `channel` column on
 * existing rows in place (looked up by `source: "shopify"` +
 * externalOrderId, since the row's *current* channel is exactly the value
 * we're trying to fix) — unlike `syncShopifyOrder`, this never inserts or
 * touches line items. The `source` filter matters once a second source
 * exists: `externalOrderId` is only unique per source, not per org, so a
 * ShipStation order could otherwise collide with a Shopify order's id and
 * get its channel overwritten by mistake.
 */
export async function backfillOrderChannels(
  organizationId: string,
  shopDomain: string,
  accessToken: string
): Promise<{ checked: number; updated: number }> {
  const shopifyOrders = await fetchShopifyOrdersSince(shopDomain, accessToken, ORDER_SYNC_START_DATE);

  let updated = 0;

  for (const shopifyOrder of shopifyOrders) {
    const resolvedChannel = resolveOrderChannel(shopifyOrder);

    const existingOrder = await db.query.orders.findFirst({
      where: and(
        eq(orders.organizationId, organizationId),
        eq(orders.source, "shopify"),
        eq(orders.externalOrderId, String(shopifyOrder.id))
      ),
    });

    if (existingOrder && existingOrder.channel !== resolvedChannel) {
      await db.update(orders).set({ channel: resolvedChannel }).where(eq(orders.id, existingOrder.id));
      updated += 1;
    }
  }

  return { checked: shopifyOrders.length, updated };
}
