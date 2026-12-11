import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { shipstationConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { fetchShipStationOrdersSince } from "@/lib/shipstation-client";
import { syncShipStationOrder } from "@/lib/shipstation-orders-sync";
import { decryptCredential } from "@/lib/credential-encryption";

/**
 * GET /api/cron/shipstation-orders
 * Daily reconciliation pass: re-fetches orders modified since each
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

  const connections = await db.query.shipstationConnections.findMany();

  let syncedConnections = 0;
  let failedConnections = 0;

  for (const connection of connections) {
    try {
      const since = connection.lastOrderSyncedAt ?? new Date(Date.now() - 24 * 60 * 60 * 1000);
      const shipStationOrders = await fetchShipStationOrdersSince(
        decryptCredential(connection.apiKey),
        decryptCredential(connection.apiSecret),
        since.toISOString()
      );

      for (const shipStationOrder of shipStationOrders) {
        await syncShipStationOrder(connection.organizationId, shipStationOrder);
      }

      await db
        .update(shipstationConnections)
        .set({ lastOrderSyncedAt: new Date() })
        .where(eq(shipstationConnections.id, connection.id));

      syncedConnections++;
    } catch (error) {
      failedConnections++;
      console.error(
        `Error reconciling ShipStation orders for connection ${connection.id}:`,
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  return NextResponse.json({ syncedConnections, failedConnections }, { status: 200 });
}
