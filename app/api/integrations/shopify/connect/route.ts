import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { getOtherProviderConnection } from "@/lib/order-source-exclusivity";

/**
 * GET /api/integrations/shopify/connect
 * Get the current organization's Shopify connection status
 */
export async function GET() {
  try {
    const user = await requireAuth();

    const shipstationConnection = await getOtherProviderConnection(user.organizationId, "shopify");

    const connection = await db.query.shopifyConnections.findFirst({
      where: eq(shopifyConnections.organizationId, user.organizationId),
    });

    if (!connection) {
      return NextResponse.json(
        { error: "No Shopify connection found", blockedByOtherProvider: !!shipstationConnection },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        shopDomain: connection.shopDomain,
        connectedAt: connection.connectedAt,
        lastSyncedAt: connection.lastSyncedAt,
        ordersScopeGranted: connection.ordersScopeGranted,
        ordersBackfilledAt: connection.ordersBackfilledAt,
        lastOrderSyncedAt: connection.lastOrderSyncedAt,
        reauthorizationRequired: connection.reauthorizationRequiredAt !== null,
        blockedByOtherProvider: false,
      },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching Shopify connection:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
