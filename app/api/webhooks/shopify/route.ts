import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { verifyShopifyHmac } from "@/lib/shopify-client";
import { syncShopifyProduct, removeShopifyChannelListing } from "@/lib/shopify-sync";
import { syncShopifyOrder } from "@/lib/shopify-orders-sync";
import type { ShopifyProduct, ShopifyProductDeletePayload, ShopifyOrder } from "@/lib/shopify-client";

/**
 * POST /api/webhooks/shopify
 * Receives product create/update/delete events from a connected Shopify store.
 * No session auth — authenticated via Shopify's HMAC webhook signature instead.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const hmacHeader = request.headers.get("x-shopify-hmac-sha256");
  const shopDomain = request.headers.get("x-shopify-shop-domain");
  const topic = request.headers.get("x-shopify-topic");

  if (!shopDomain) {
    return NextResponse.json({ error: "Missing shop domain header" }, { status: 400 });
  }

  const connection = await db.query.shopifyConnections.findFirst({
    where: eq(shopifyConnections.shopDomain, shopDomain),
  });

  if (!connection) {
    return NextResponse.json({ error: "Unknown shop" }, { status: 404 });
  }

  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;

  if (!clientSecret) {
    console.error("SHOPIFY_CLIENT_SECRET must be set");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }

  const isValid = verifyShopifyHmac(rawBody, hmacHeader, clientSecret);

  if (!isValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    if (topic === "orders/create" || topic === "orders/updated" || topic === "orders/cancelled") {
      const shopifyOrder: ShopifyOrder = JSON.parse(rawBody);
      await syncShopifyOrder(connection.organizationId, shopifyOrder);
    } else if (topic === "products/delete") {
      const payload: Partial<ShopifyProductDeletePayload> = JSON.parse(rawBody);

      // Acknowledge rather than 500: a retry can't fix a payload with no id,
      // and repeated failures get the webhook subscription removed.
      if (typeof payload.id !== "number" || !Number.isSafeInteger(payload.id)) {
        console.error("Ignoring Shopify products/delete payload without a numeric id", { shopDomain });
      } else {
        await removeShopifyChannelListing(connection.organizationId, payload.id);
      }
    } else {
      const shopifyProduct: ShopifyProduct = JSON.parse(rawBody);
      await syncShopifyProduct(connection.organizationId, shopifyProduct);
    }

    return NextResponse.json({ received: true }, { status: 200 });
  } catch (error) {
    console.error("Error processing Shopify webhook:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
