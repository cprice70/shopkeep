import { eq } from "drizzle-orm";
import { db } from "./db";
import { syncServiceConnections } from "@/drizzle/schema";
import { decryptCredential } from "./credential-encryption";
import { createFeedClient, FeedAuthError, FeedUnavailableError } from "./sync-service-client";
import { applyFeedPage } from "./sync-service-apply";

export const PAGE_LIMIT = 200;
export const MAX_PAGES_PER_RUN = 25;

export type SyncServiceConnectionRow = typeof syncServiceConnections.$inferSelect;

export interface PullResult {
  /** Events read from the feed this run. */
  pulled: number;
  /** Events that changed stored state. */
  changed: number;
  /** Events counted but not stored (unsupported channel, null money, malformed payload, unknown type). */
  skipped: number;
  failed: boolean;
}

/**
 * Pulls up to MAX_PAGES_PER_RUN pages (200 events each) starting from the
 * connection's stored cursor, applying and advancing the cursor one page at
 * a time. The connection row is the snapshot this run works from: its
 * feed epoch is fixed for the whole run, and the run stops as soon as a
 * cursor write is rejected because the row moved on (see applyFeedPage).
 * Vercel functions default to a 300s timeout; the page cap keeps a
 * first sync well under that -- the next trigger (webhook or cron) picks up
 * from wherever this run left off.
 *
 * Every run logs one summary line with the changed and skipped counts, even
 * when both are zero or everything was skipped. In project 3 a fully-skipped
 * page logged the same "pages:1, orders:0" as a clean replay, and the silence
 * read as success for two runs; the skipped count is what tells them apart.
 */
export async function pullAndApply(connection: SyncServiceConnectionRow): Promise<PullResult> {
  const pullToken = decryptCredential(connection.pullToken);
  const client = createFeedClient({ serviceUrl: connection.serviceUrl, pullToken });

  let cursor = connection.cursor;
  let pulled = 0;
  let changed = 0;
  let skipped = 0;

  const finish = (failed: boolean): PullResult => {
    console.info("Sync service pull", { connectionId: connection.id, pulled, changed, skipped, failed });
    return { pulled, changed, skipped, failed };
  };

  try {
    for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
      const result = await client.pull(cursor, PAGE_LIMIT);

      if (result.remoteTenantId !== connection.organizationId) {
        console.error("Sync service feed tenant mismatch", {
          connectionId: connection.id,
          expected: connection.organizationId,
          got: result.remoteTenantId,
        });
        return finish(true);
      }

      const applied = await applyFeedPage(
        { connectionId: connection.id, cursor, feedEpoch: connection.feedEpoch },
        connection.organizationId,
        result.events,
        result.nextCursor,
        new Date()
      );
      pulled += result.events.length;
      changed += applied.changed;
      skipped += applied.skipped;
      cursor = result.nextCursor;

      if (!applied.advanced) {
        // The cursor was reset (ownership flip, reconnect) or another pull
        // moved it while this page was in flight. Stop rather than page on
        // from a position the row no longer holds.
        console.info("Sync service cursor moved during pull; stopping", { connectionId: connection.id });
        break;
      }
      if (result.events.length === 0 || result.events.length < PAGE_LIMIT) break;
    }

    return finish(false);
  } catch (error) {
    if (error instanceof FeedAuthError) {
      await db
        .update(syncServiceConnections)
        .set({ reauthorizationRequiredAt: new Date() })
        .where(eq(syncServiceConnections.id, connection.id));
      console.error("Sync service pull token rejected; reauthorization required", { connectionId: connection.id });
      return finish(true);
    }

    // FeedUnavailableError, or anything unexpected: leave the cursor
    // untouched so the next trigger retries the same window.
    console.error("Sync service unreachable", {
      connectionId: connection.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return finish(true);
  }
}
