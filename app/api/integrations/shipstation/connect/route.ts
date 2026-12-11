import { NextRequest, NextResponse } from "next/server";
import { requireAuth, requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shipstationConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import {
  verifyShipStationCredentials,
  unregisterShipStationWebhook,
  fetchShipStationOrdersSince,
  ORDER_SYNC_START_DATE,
} from "@/lib/shipstation-client";
import { syncShipStationOrder } from "@/lib/shipstation-orders-sync";
import { getOtherProviderConnection } from "@/lib/order-source-exclusivity";
import { decryptCredential, encryptCredential } from "@/lib/credential-encryption";

/**
 * GET /api/integrations/shipstation/connect
 * Get the current organization's ShipStation connection status.
 */
export async function GET() {
  try {
    const user = await requireAuth();

    const shopifyConnection = await getOtherProviderConnection(user.organizationId, "shipstation");

    const connection = await db.query.shipstationConnections.findFirst({
      where: eq(shipstationConnections.organizationId, user.organizationId),
    });

    if (!connection) {
      return NextResponse.json(
        { error: "No ShipStation connection found", blockedByOtherProvider: !!shopifyConnection },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        connectedAt: connection.connectedAt,
        lastOrderSyncedAt: connection.lastOrderSyncedAt,
        ordersBackfilledAt: connection.ordersBackfilledAt,
        blockedByOtherProvider: false,
      },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching ShipStation connection:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/integrations/shipstation/connect
 * Body: { apiKey: string, apiSecret: string, backfillOrders?: boolean }
 * Validates and stores ShipStation credentials and optionally backfills
 * orders since ORDER_SYNC_START_DATE. New orders arrive through the scheduled
 * sync; no webhook is registered.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireOwner();
    const organizationId = user.organizationId;

    const body = await request.json();
    const apiKey: string | undefined = body.apiKey;
    const apiSecret: string | undefined = body.apiSecret;
    const backfillOrders: boolean = body.backfillOrders === true;

    if (!apiKey || !apiSecret) {
      return NextResponse.json({ error: "apiKey and apiSecret are required" }, { status: 400 });
    }

    // Encrypt before any ShipStation call, so a missing or malformed
    // CREDENTIALS_ENCRYPTION_KEY fails before anything else happens.
    const encryptedApiKey = encryptCredential(apiKey);
    const encryptedApiSecret = encryptCredential(apiSecret);

    const existingShopifyConnection = await getOtherProviderConnection(organizationId, "shipstation");

    if (existingShopifyConnection) {
      return NextResponse.json(
        { error: "Disconnect Shopify before connecting ShipStation." },
        { status: 409 }
      );
    }

    const credentialsValid = await verifyShipStationCredentials(apiKey, apiSecret);

    if (!credentialsValid) {
      return NextResponse.json({ error: "Invalid ShipStation API key or secret." }, { status: 400 });
    }

    const existingConnection = await db.query.shipstationConnections.findFirst({
      where: eq(shipstationConnections.organizationId, organizationId),
    });

    if (existingConnection) {
      // Earlier versions subscribed a webhook under the stored credentials.
      // Remove it with those (the new ones may belong to another ShipStation
      // account). Best effort: the old credentials may already be revoked,
      // and a leftover subscription only delivers to a route that is gone.
      try {
        await unregisterShipStationWebhook(
          decryptCredential(existingConnection.apiKey),
          decryptCredential(existingConnection.apiSecret)
        );
      } catch (error) {
        console.error(
          "Failed to unregister previous ShipStation webhook during reconnect:",
          error instanceof Error ? error.message : String(error)
        );
      }
    }

    let connectionId: string;
    let shouldBackfillOrders: boolean;

    if (existingConnection) {
      connectionId = existingConnection.id;
      shouldBackfillOrders = backfillOrders && !existingConnection.ordersBackfilledAt;
      await db
        .update(shipstationConnections)
        .set({ apiKey: encryptedApiKey, apiSecret: encryptedApiSecret })
        .where(eq(shipstationConnections.id, existingConnection.id));
    } else {
      const newConnection = await db
        .insert(shipstationConnections)
        .values({
          id: createId(),
          organizationId,
          apiKey: encryptedApiKey,
          apiSecret: encryptedApiSecret,
        })
        .returning();

      connectionId = newConnection[0].id;
      shouldBackfillOrders = backfillOrders;
    }

    if (shouldBackfillOrders) {
      const shipStationOrders = await fetchShipStationOrdersSince(apiKey, apiSecret, ORDER_SYNC_START_DATE);

      for (const shipStationOrder of shipStationOrders) {
        await syncShipStationOrder(organizationId, shipStationOrder);
      }

      await db
        .update(shipstationConnections)
        .set({ ordersBackfilledAt: new Date() })
        .where(eq(shipstationConnections.id, connectionId));
    }

    await db
      .update(shipstationConnections)
      .set({ lastOrderSyncedAt: new Date() })
      .where(eq(shipstationConnections.id, connectionId));

    return NextResponse.json({ message: "ShipStation connected" }, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error connecting ShipStation:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
