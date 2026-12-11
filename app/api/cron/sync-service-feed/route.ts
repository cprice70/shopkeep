import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { syncServiceConnections } from "@/drizzle/schema";
import { isNull } from "drizzle-orm";
import { pullAndApply } from "@/lib/sync-service-pull";

/**
 * GET /api/cron/sync-service-feed
 * Daily-plus reconciliation pass: pulls every organization's sync service
 * connection, as a backstop for a missed or never-arrived webhook.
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

  // A rejected token fails identically every run until the owner reconnects
  // (reconnecting clears the flag), so skip flagged connections.
  const connections = await db.query.syncServiceConnections.findMany({
    where: isNull(syncServiceConnections.reauthorizationRequiredAt),
  });

  let pulled = 0;
  let failed = 0;
  let changed = 0;
  let skipped = 0;

  for (const connection of connections) {
    try {
      const result = await pullAndApply(connection);
      changed += result.changed;
      skipped += result.skipped;
      if (result.failed) {
        failed += 1;
      } else {
        pulled += 1;
      }
    } catch (error) {
      failed += 1;
      console.error(`Error pulling sync service feed for connection ${connection.id}:`, error instanceof Error ? error.message : String(error));
    }
  }

  return NextResponse.json({ pulled, failed, changed, skipped }, { status: 200 });
}
