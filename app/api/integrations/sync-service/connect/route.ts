import { NextRequest, NextResponse } from "next/server";
import { requireAuth, requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { syncServiceConnections, syncServiceListings } from "@/drizzle/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { encryptCredential } from "@/lib/credential-encryption";
import { createFeedClient } from "@/lib/sync-service-client";

const STALE_AFTER_MS = 15 * 60 * 1000;

/**
 * Never log error.message: Drizzle query errors embed the bound parameters,
 * which on the connect path include the encrypted token and signing secret.
 */
function safeErrorDetail(error: unknown): string {
  return error instanceof Error && error.cause instanceof Error
    ? error.cause.message
    : error instanceof Error
      ? error.name
      : "unknown error";
}

function isAllowedServiceUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  // http is allowed outside production for local development only.
  return parsed.protocol === "https:" || (parsed.protocol === "http:" && process.env.NODE_ENV !== "production");
}

/**
 * GET /api/integrations/sync-service/connect
 * Current organization's sync service subscription status, freshness, and
 * the marketplace channels the mirror has non-removed listings for -- the
 * marketplace connections the service reports, derived from
 * sync_service_listings rather than a dedicated status table.
 */
export async function GET() {
  try {
    const user = await requireAuth();

    const connection = await db.query.syncServiceConnections.findFirst({
      where: eq(syncServiceConnections.organizationId, user.organizationId),
    });

    if (!connection) {
      return NextResponse.json({ connected: false }, { status: 404 });
    }

    const channelRows = await db
      .selectDistinct({ channel: syncServiceListings.channel })
      .from(syncServiceListings)
      .where(and(eq(syncServiceListings.organizationId, user.organizationId), isNull(syncServiceListings.removedAt)));

    const stale = !connection.lastPulledAt || Date.now() - connection.lastPulledAt.getTime() > STALE_AFTER_MS;

    return NextResponse.json(
      {
        connected: true,
        serviceUrl: connection.serviceUrl,
        subscriptionId: connection.subscriptionId,
        connectedAt: connection.connectedAt,
        lastPulledAt: connection.lastPulledAt,
        lastEventAt: connection.lastEventAt,
        reauthorizationRequiredAt: connection.reauthorizationRequiredAt,
        stale,
        channels: channelRows.map((row) => row.channel),
      },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    console.error("Error fetching sync service connection:", safeErrorDetail(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/integrations/sync-service/connect
 * Body: { serviceUrl, subscriptionId, pullToken, signingSecret }
 * These come from shop-service's create-subscription.ts script, run once by
 * an operator -- there's no OAuth flow here.
 * Verifies the token against the feed itself (a cursor-0, limit-1 pull,
 * checking the returned remote_tenant_id) before storing anything, and
 * always resets cursor/freshness columns: a new subscription's cursor
 * starts at 0 server-side too, so a locally-remembered cursor from a
 * previous subscription wouldn't mean anything against it.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireOwner();
    const organizationId = user.organizationId;

    const body = await request.json();
    const serviceUrl: string | undefined = body.serviceUrl;
    const subscriptionId: string | undefined = body.subscriptionId;
    const pullToken: string | undefined = body.pullToken;
    const signingSecret: string | undefined = body.signingSecret;

    if (!serviceUrl || !subscriptionId || !pullToken || !signingSecret) {
      return NextResponse.json(
        { error: "serviceUrl, subscriptionId, pullToken, and signingSecret are required" },
        { status: 400 }
      );
    }

    if (!isAllowedServiceUrl(serviceUrl)) {
      return NextResponse.json({ error: "serviceUrl must be an https URL" }, { status: 400 });
    }

    const client = createFeedClient({ serviceUrl, pullToken });
    let verification;
    try {
      verification = await client.pull(0, 1);
    } catch {
      return NextResponse.json({ error: "Could not verify sync service credentials" }, { status: 400 });
    }

    if (verification.remoteTenantId !== organizationId) {
      return NextResponse.json(
        { error: "This subscription's remote_tenant_id does not match this organization" },
        { status: 400 }
      );
    }

    const values = {
      serviceUrl,
      subscriptionId,
      pullToken: encryptCredential(pullToken),
      signingSecret: encryptCredential(signingSecret),
      cursor: 0,
      lastPulledAt: null,
      lastEventAt: null,
      reauthorizationRequiredAt: null,
    };

    const existingConnection = await db.query.syncServiceConnections.findFirst({
      where: eq(syncServiceConnections.organizationId, organizationId),
    });

    if (existingConnection) {
      // Bump the epoch so a pull still running against the old subscription
      // can't write its cursor over this reset.
      await db
        .update(syncServiceConnections)
        .set({ ...values, feedEpoch: sql`${syncServiceConnections.feedEpoch} + 1` })
        .where(eq(syncServiceConnections.id, existingConnection.id));
    } else {
      await db.insert(syncServiceConnections).values({ id: createId(), organizationId, ...values }).returning();
    }

    return NextResponse.json({ message: "Sync service connected" }, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    console.error("Error connecting sync service:", safeErrorDetail(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
