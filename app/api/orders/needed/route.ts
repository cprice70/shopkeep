import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { orders, syncServiceListings } from "@/drizzle/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { isAwaitingShipment } from "@/lib/order-status";
import { addStock, fillByOrder, sumNeededItems, type NeededLine, type NeededResponse } from "@/lib/needed-items";

const EMPTY: NeededResponse = { items: [], orders: [], marketplaceFulfilled: [], stockSyncedAt: null };

/**
 * GET /api/orders/needed?sources=sync_service,shipstation
 * What it takes to fill the orders awaiting shipment: one pick-list row per
 * SKU with the stock on hand and how many are short, plus each waiting order's
 * unit count and whether a short SKU blocks it. Lines the marketplace ships
 * itself (FBA) are left out, and orders made up only of such lines are listed
 * in `marketplaceFulfilled`. `sources` is the dashboard's
 * connected order sources, so this covers the same orders as its waiting list.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth();
    const sources = (request.nextUrl.searchParams.get("sources") ?? "").split(",").filter(Boolean);
    if (sources.length === 0) return NextResponse.json(EMPTY, { status: 200 });

    const candidates = await db.query.orders.findMany({
      where: and(
        eq(orders.organizationId, user.organizationId),
        inArray(orders.source, sources as (typeof orders.source.enumValues)[number][]),
        isNull(orders.cancelledAt)
      ),
      columns: { id: true, source: true, fulfillmentStatus: true, financialStatus: true },
      with: {
        lineItems: {
          columns: { sku: true, quantity: true, title: true, fulfillment: true },
          with: { product: { columns: { name: true } } },
        },
      },
    });

    const awaiting = candidates.filter(
      (order) => sources.includes(order.source) && isAwaitingShipment({ ...order, cancelledAt: null })
    );
    // The marketplace ships "fba" lines from its own warehouse, so they are not pulled from the shelf.
    const withOwnLines = awaiting.map((order) => ({
      ...order,
      lineItems: order.lineItems.filter((line) => line.fulfillment !== "fba"),
      allMarketplace: order.lineItems.length > 0 && order.lineItems.every((line) => line.fulfillment === "fba"),
    }));
    const marketplaceFulfilled = withOwnLines.filter((order) => order.allMarketplace).map((order) => order.id);
    const waiting = withOwnLines.filter((order) => !order.allMarketplace);
    const lines = waiting.flatMap((order) => order.lineItems);
    if (lines.length === 0) return NextResponse.json({ ...EMPTY, marketplaceFulfilled }, { status: 200 });

    // A blank SKU identifies nothing, so it is never matched to a listing.
    const skus = [...new Set(lines.map((line) => line.sku).filter(Boolean))];

    // Shopify listings name the variant ("Cedar Eyeglass Holder — Red & White") and
    // carry the stock count every channel mirrors.
    const listings = skus.length === 0 ? [] : await db
      .select({
        sku: syncServiceListings.externalSku,
        title: syncServiceListings.title,
        quantity: syncServiceListings.quantity,
        lastSeenAt: syncServiceListings.lastSeenAt,
      })
      .from(syncServiceListings)
      .where(
        and(
          eq(syncServiceListings.organizationId, user.organizationId),
          eq(syncServiceListings.channel, "shopify"),
          isNull(syncServiceListings.removedAt),
          inArray(syncServiceListings.externalSku, skus)
        )
      );
    const matched = listings.filter((listing) => listing.sku);
    const shopifyTitleOf = new Map(matched.map((listing) => [listing.sku, listing.title]));

    // A SKU with no listing that reports a quantity stays out of the map: its stock is unknown, not zero.
    const leftBySku = new Map<string, number>();
    let stockSyncedAt: Date | null = null;
    for (const listing of matched) {
      if (listing.quantity === null || listing.quantity === undefined) continue;
      leftBySku.set(listing.sku, (leftBySku.get(listing.sku) ?? 0) + listing.quantity);
      const seenAt = listing.lastSeenAt ? new Date(listing.lastSeenAt) : null;
      if (seenAt && (!stockSyncedAt || seenAt > stockSyncedAt)) stockSyncedAt = seenAt;
    }

    const needed = sumNeededItems(
      lines.map(
        (line): NeededLine => ({
          sku: line.sku,
          quantity: line.quantity,
          lineTitle: line.title,
          productName: line.product?.name ?? null,
          shopifyTitle: shopifyTitleOf.get(line.sku) ?? null,
        })
      )
    );
    const items = addStock(needed, leftBySku);
    const response: NeededResponse = {
      items,
      orders: fillByOrder(
        waiting.map((order) => ({ orderId: order.id, lines: order.lineItems })),
        items
      ),
      marketplaceFulfilled,
      stockSyncedAt: stockSyncedAt ? stockSyncedAt.toISOString() : null,
    };

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error computing needed items:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
