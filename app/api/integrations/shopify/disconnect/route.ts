import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { unregisterShopifyWebhooks } from "@/lib/shopify-client";
import {
  getShopifyAccessToken,
  withShopifyAccessToken,
  ShopifyReauthorizationRequiredError,
} from "@/lib/shopify-access-token";

/**
 * POST /api/integrations/shopify/disconnect
 * Removes the organization's Shopify connection and unregisters its webhooks.
 * Already-synced products, channels, shipments, and BOM are untouched.
 */
export async function POST() {
  try {
    const user = await requireOwner();

    const connection = await db.query.shopifyConnections.findFirst({
      where: eq(shopifyConnections.organizationId, user.organizationId),
    });

    if (!connection) {
      return NextResponse.json({ error: "No Shopify connection found" }, { status: 404 });
    }

    // Confirm there's a usable access token before attempting to unregister.
    // Any failure here (a reauthorization mark, a legacy migration Shopify
    // rejects outright, a refresh returning something unusable, etc.) means
    // ShopKeep can't remove the subscriptions itself. Shopify deletes them
    // on uninstall; otherwise deliveries get 404 "Unknown shop" and Shopify
    // removes them after repeated failures.
    let hasAccessToken = true;
    try {
      await getShopifyAccessToken(connection.id);
    } catch (error) {
      hasAccessToken = false;
      console.error(
        `Disconnecting ${connection.shopDomain} without unregistering webhooks: no usable Shopify access token`,
        error instanceof Error ? error.message : String(error)
      );
    }

    if (hasAccessToken) {
      try {
        await withShopifyAccessToken(connection.id, (accessToken) =>
          unregisterShopifyWebhooks(connection.shopDomain, accessToken)
        );
      } catch (error) {
        // Any other error (a transient Shopify failure, say) propagates to
        // the route's catch below as a 500, so a merchant can retry by
        // clicking Disconnect again.
        if (!(error instanceof ShopifyReauthorizationRequiredError)) throw error;
        console.error(`Disconnecting ${connection.shopDomain} without unregistering webhooks: access needs reauthorization`);
      }
    }

    await db.delete(shopifyConnections).where(eq(shopifyConnections.id, connection.id));

    return NextResponse.json({ message: "Shopify store disconnected" }, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error disconnecting Shopify store:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
