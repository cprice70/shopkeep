import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shipstationConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { unregisterShipStationWebhook } from "@/lib/shipstation-client";
import { decryptCredential } from "@/lib/credential-encryption";
import { removeShipStationConnection } from "@/lib/order-ownership";

/**
 * POST /api/integrations/shipstation/disconnect
 * Removes the organization's ShipStation connection, unregisters its
 * webhook, and hands every channel ShipStation owned to the sync service
 * (rewinding its feed so their skipped orders replay). Already-synced
 * orders are untouched.
 *
 * Unregistering is best effort: a ShipStation account that is closed or
 * whose credentials were revoked can't list its webhooks, and that must not
 * keep the connection -- and the channels it owns -- stuck here.
 */
export async function POST() {
  try {
    const user = await requireOwner();

    const connection = await db.query.shipstationConnections.findFirst({
      where: eq(shipstationConnections.organizationId, user.organizationId),
    });

    if (!connection) {
      return NextResponse.json({ error: "No ShipStation connection found" }, { status: 404 });
    }

    try {
      await unregisterShipStationWebhook(
        decryptCredential(connection.apiKey),
        decryptCredential(connection.apiSecret)
      );
    } catch (error) {
      console.error("Could not unregister ShipStation webhook; disconnecting anyway:", error);
    }

    const { handedOff } = await removeShipStationConnection(user.organizationId);

    return NextResponse.json({ message: "ShipStation disconnected", handedOff }, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error disconnecting ShipStation:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
