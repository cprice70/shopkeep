import { db } from "@/lib/db";
import { products, orders, orderLineItems, channelEnum, orderSourceEnum } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

type Channel = (typeof channelEnum.enumValues)[number];
type OrderSource = (typeof orderSourceEnum.enumValues)[number];

export interface NormalizedLineItem {
  sku: string | null;
  quantity: number;
  price: string;
  title: string;
  /** Who ships the line: "mfn" (the merchant) or "fba" (the marketplace). Absent when the source does not say. */
  fulfillment?: "mfn" | "fba" | null;
}

export interface NormalizedOrder {
  organizationId: string;
  source: OrderSource;
  channel: Channel;
  externalOrderId: string;
  orderNumber: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: string;
  currency: string;
  orderedAt: Date;
  cancelledAt: Date | null;
  /** undefined: this writer knows nothing about the deadline, leave the column alone. null: no deadline. */
  shipBy?: Date | null;
  lineItems: NormalizedLineItem[];
}

/**
 * Create or update a ShopKeep order (matched by organizationId + source +
 * externalOrderId) and replace its line items. Each line item is
 * SKU-matched against local products; an unmatched SKU is still recorded
 * (financials aren't lost), just with a null productId. Source-agnostic —
 * shared by every order-syncing integration (Shopify, ShipStation).
 */
export async function upsertNormalizedOrder(order: NormalizedOrder): Promise<void> {
  const existingOrder = await db.query.orders.findFirst({
    where: and(
      eq(orders.organizationId, order.organizationId),
      eq(orders.source, order.source),
      eq(orders.externalOrderId, order.externalOrderId)
    ),
  });

  // `channel` is intentionally included here so it's written on both the
  // insert AND the update path, not just insert — this lets it self-correct
  // on every sync if a marketplace's tags/source_name signal drifts between
  // syncs, rather than leaving a stale value stuck on the row.
  const orderValues = {
    channel: order.channel,
    financialStatus: order.financialStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    totalPrice: order.totalPrice,
    currency: order.currency,
    orderedAt: order.orderedAt,
    cancelledAt: order.cancelledAt,
    updatedAt: new Date(),
  };
  // Only writers that know about deadlines touch the column; an event without
  // shipBy must not erase one already stored.
  const shipByUpdate = order.shipBy === undefined ? {} : { shipBy: order.shipBy };

  let orderId: string;

  if (existingOrder) {
    orderId = existingOrder.id;
    await db.update(orders).set({ ...orderValues, ...shipByUpdate }).where(eq(orders.id, existingOrder.id));
    await db.delete(orderLineItems).where(eq(orderLineItems.orderId, existingOrder.id));
  } else {
    const newOrder = await db
      .insert(orders)
      .values({
        id: createId(),
        organizationId: order.organizationId,
        source: order.source,
        externalOrderId: order.externalOrderId,
        orderNumber: order.orderNumber,
        ...orderValues,
        shipBy: order.shipBy ?? null,
      })
      .returning();

    orderId = newOrder[0].id;
  }

  for (const lineItem of order.lineItems) {
    let productId: string | null = null;

    if (lineItem.sku) {
      const matchedProduct = await db.query.products.findFirst({
        where: and(eq(products.organizationId, order.organizationId), eq(products.sku, lineItem.sku)),
      });
      productId = matchedProduct?.id ?? null;
      if (!matchedProduct) {
        console.error("Unmatched SKU for order line item", {
          sku: lineItem.sku,
          externalOrderId: order.externalOrderId,
          organizationId: order.organizationId,
        });
      }
    }

    await db.insert(orderLineItems).values({
      id: createId(),
      orderId,
      productId,
      sku: lineItem.sku ?? "",
      quantity: lineItem.quantity,
      price: lineItem.price,
      title: lineItem.title,
      fulfillment: lineItem.fulfillment ?? null,
    });
  }
}

/**
 * Marks an existing order cancelled without touching its money or line
 * items, for a cancel event that arrived without a total (see
 * mapWireCancellation). Returns false when no such order exists: an order
 * ShopKeep never stored has nothing on the dashboard to clear, and there is
 * no money to create it with.
 */
export async function applyOrderCancellation(
  organizationId: string,
  source: OrderSource,
  cancellation: { externalOrderId: string; fulfillmentStatus: string | null; cancelledAt: Date }
): Promise<boolean> {
  const updated = await db
    .update(orders)
    .set({
      fulfillmentStatus: cancellation.fulfillmentStatus,
      cancelledAt: cancellation.cancelledAt,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(orders.organizationId, organizationId),
        eq(orders.source, source),
        eq(orders.externalOrderId, cancellation.externalOrderId)
      )
    )
    .returning({ id: orders.id });
  return updated.length > 0;
}
