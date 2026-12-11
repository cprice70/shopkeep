import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { shopifyConnections } from "@/drizzle/schema";
import { and, eq, isNull } from "drizzle-orm";
import { fetchShopifyOrdersSince } from "@/lib/shopify-client";
import { syncShopifyOrder } from "@/lib/shopify-orders-sync";
import { withShopifyAccessToken, ShopifyReauthorizationRequiredError } from "@/lib/shopify-access-token";

/**
 * GET /api/cron/shopify-orders
 * Daily reconciliation pass: re-fetches orders updated since each
 * connection's last order sync, as a safety net for missed webhook
 * deliveries. Not the primary sync path.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error("CRON_SECRET must be set");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }

  if (!isAuthorizedCronRequest(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const connections = await db.query.shopifyConnections.findMany({
    // Skip connections already marked for reauthorization — they'll fail
    // and log every day until the merchant reconnects.
    where: and(
      eq(shopifyConnections.ordersScopeGranted, true),
      isNull(shopifyConnections.reauthorizationRequiredAt)
    ),
  });

  let syncedConnections = 0;
  let failedConnections = 0;

  for (const connection of connections) {
    try {
      const since = connection.lastOrderSyncedAt ?? new Date(Date.now() - 24 * 60 * 60 * 1000);
      const shopifyOrders = await withShopifyAccessToken(connection.id, (accessToken) =>
        fetchShopifyOrdersSince(connection.shopDomain, accessToken, since.toISOString())
      );

      for (const shopifyOrder of shopifyOrders) {
        await syncShopifyOrder(connection.organizationId, shopifyOrder);
      }

      await db
        .update(shopifyConnections)
        .set({ lastOrderSyncedAt: new Date() })
        .where(eq(shopifyConnections.id, connection.id));

      syncedConnections++;
    } catch (error) {
      failedConnections++;
      if (error instanceof ShopifyReauthorizationRequiredError) {
        console.error(`Shopify connection ${connection.id} needs to be reconnected; skipping order reconciliation`);
        continue;
      }
      console.error(
        `Error reconciling Shopify orders for connection ${connection.id}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  return NextResponse.json({ syncedConnections, failedConnections }, { status: 200 });
}
