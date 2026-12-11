import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { backfillOrderChannels } from "@/lib/shopify-orders-sync";
import { withShopifyAccessToken, ShopifyReauthorizationRequiredError } from "@/lib/shopify-access-token";

/**
 * POST /api/integrations/shopify/backfill-channels
 * One-time repair for orders synced before per-order channel resolution
 * existed: re-checks each order's marketplace and corrects its channel
 * column in place. Safe to run more than once (no-op once channels match).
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

    const result = await withShopifyAccessToken(connection.id, (accessToken) =>
      backfillOrderChannels(user.organizationId, connection.shopDomain, accessToken)
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    if (error instanceof ShopifyReauthorizationRequiredError) {
      return NextResponse.json({ error: "Reconnect Shopify to continue." }, { status: 409 });
    }

    console.error("Error backfilling order channels:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
