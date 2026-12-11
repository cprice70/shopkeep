import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shipstationConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { backfillFulfillmentStatus } from "@/lib/shipstation-orders-sync";
import { decryptCredential } from "@/lib/credential-encryption";

/**
 * POST /api/integrations/shipstation/backfill-fulfillment-status
 * One-time repair for orders synced before ShipStation's "shipped" status
 * was mapped to "fulfilled": re-checks each order's fulfillment status and
 * corrects it in place. Safe to run more than once (no-op once statuses
 * match).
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

    const result = await backfillFulfillmentStatus(
      user.organizationId,
      decryptCredential(connection.apiKey),
      decryptCredential(connection.apiSecret)
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error backfilling ShipStation fulfillment status:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
