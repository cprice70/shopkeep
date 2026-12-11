import { after, NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { syncServiceConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { decryptCredential } from "@/lib/credential-encryption";
import {
  verifySyncServiceSignature,
  SYNC_SERVICE_SIGNATURE_HEADER,
  SYNC_SERVICE_TIMESTAMP_HEADER,
} from "@/lib/sync-service-signature";
import { pullAndApply } from "@/lib/sync-service-pull";

/**
 * POST /api/webhooks/sync-service
 * A signed nudge from shop-service that new events are available. Never
 * applies the posted body -- verifies the signature, acks, then runs the
 * same pull the cron backstop runs. One apply path, so delivery order or a
 * dropped message can't corrupt state; only the cursor decides what's
 * applied.
 *
 * The pull is scheduled with `after` rather than awaited: shop-service
 * counts a failed or dropped delivery against the subscription and pauses
 * push after 5 with no automatic reset, and a first sync can take many
 * pages. So this acks first and pulls asynchronously.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();

  let remoteTenantId: unknown;
  try {
    remoteTenantId = JSON.parse(rawBody)?.remote_tenant_id;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof remoteTenantId !== "string" || !remoteTenantId) {
    return NextResponse.json({ error: "Missing remote_tenant_id" }, { status: 400 });
  }

  // remote_tenant_id was set to this organization's own id at subscription
  // creation time, so it doubles as the organization lookup key. Naming a
  // tenant here proves nothing on its own -- the signature check below is
  // what actually verifies the sender.
  const connection = await db.query.syncServiceConnections.findFirst({
    where: eq(syncServiceConnections.organizationId, remoteTenantId),
  });

  if (!connection) {
    return NextResponse.json({ error: "Unknown organization" }, { status: 404 });
  }

  const signingSecret = decryptCredential(connection.signingSecret);
  const isValid = verifySyncServiceSignature({
    secret: signingSecret,
    body: rawBody,
    signature: request.headers.get(SYNC_SERVICE_SIGNATURE_HEADER),
    timestamp: request.headers.get(SYNC_SERVICE_TIMESTAMP_HEADER),
    now: Date.now(),
  });

  if (!isValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  after(async () => {
    try {
      await pullAndApply(connection);
    } catch (error) {
      console.error("Sync service webhook pull failed", {
        connectionId: connection.id,
        error: error instanceof Error ? error.name : String(error),
      });
    }
  });

  return NextResponse.json({ received: true }, { status: 200 });
}
