import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { syncServiceConnections } from "@/drizzle/schema";
import { loadOrderOwnership } from "./order-ownership";
import { applyOrderCancellation, upsertNormalizedOrder } from "./order-sync";
import { isSupportedChannel, mapWireCancellation, mapWireOrder } from "./sync-service-map";
import { applyListingUpserted, applyListingRemoved } from "./sync-service-aggregate";
import { isWireListing, isWireListingRemoved, isWireOrder } from "./sync-service-guards";
import type { FeedEvent } from "./sync-service-types";

export interface ApplyPageResult {
  changed: number;
  skipped: number;
  /**
   * False when the cursor was not advanced because the connection moved on
   * while this page was in flight: its cursor was reset (ownership flip,
   * reconnect) or another pull advanced it first. The caller must stop
   * paging; the next trigger resumes from whatever the row now says.
   */
  advanced: boolean;
}

/** Where a page was fetched from: the connection's cursor and feed epoch at that moment. */
export interface FeedPageOrigin {
  connectionId: string;
  cursor: number;
  feedEpoch: number;
}

/**
 * Applies one page of feed events for an organization and advances its
 * connection's cursor/freshness columns in the same call.
 *
 * The cursor advance is a compare-and-set against `origin`: it only lands if
 * the row still holds the cursor and feed epoch the page was fetched from.
 * setChannelOrderOwner rewinds the cursor to 0 and bumps the epoch so the
 * feed replays orders skipped under ShipStation; an unconditional write here
 * would let a pull already in flight overwrite that rewind and silently drop
 * the replay. The epoch (not just the cursor) is compared because a rewind
 * can land on a pull that started at cursor 0, and because this page's
 * ownership snapshot may predate the flip. Applying the page's events is
 * still fine when the write is rejected -- they are idempotent upserts. No db.transaction
 * wraps this: every write below is either an upsert-by-natural-key
 * (upsertNormalizedOrder, applyListingUpserted/Removed) or a full recompute
 * from current stored state, so replaying this same page after a crash
 * reproduces the same end state.
 *
 * order.upserted goes through upsertNormalizedOrder, which writes via the
 * module-level `db` client rather than any transaction passed in here --
 * that's fine for the same idempotency reason.
 *
 * connection.status_changed / connection.issue_opened / connection.issue_resolved
 * are recognized (not skipped) but currently write nothing beyond
 * last_event_at below.
 *
 * An order is skipped (counted as skipped) unless the sync service owns its
 * channel (lib/order-ownership.ts): ShipStation may import the same
 * marketplace order under source "shipstation", and the orders unique key
 * includes source, so ingesting both would show the order twice. Listings and
 * inventory still flow. Ownership is read once per page.
 *
 * A payload that fails its shape check is skipped and counted, never thrown:
 * throwing would wedge the cursor on an event no retry can fix. Genuine errors
 * (database down) still propagate on purpose -- swallowing them would advance
 * the cursor past events that were never applied.
 */
export async function applyFeedPage(
  origin: FeedPageOrigin,
  organizationId: string,
  events: FeedEvent[],
  nextCursor: number,
  now: Date
): Promise<ApplyPageResult> {
  let changed = 0;
  let skipped = 0;
  let lastEventAt: Date | null = null;

  const ownerOf = await loadOrderOwnership(organizationId);

  for (const event of events) {
    // An unparseable timestamp must not reach the column (Drizzle would throw
    // and wedge the page); the freshness column just keeps its previous value.
    const occurredAt = new Date(event.occurredAt);
    if (Number.isFinite(occurredAt.getTime())) lastEventAt = occurredAt;
    const channel = event.channel;

    if (event.type === "order.upserted") {
      if (!isSupportedChannel(channel) || ownerOf(channel) !== "sync_service") {
        skipped += 1;
        continue;
      }
      if (!isWireOrder(event.payload)) {
        console.error("Skipping malformed order.upserted payload", { organizationId, seq: event.seq });
        skipped += 1;
        continue;
      }
      const normalized = mapWireOrder(organizationId, channel, event.payload);
      if (!normalized) {
        const cancellation = mapWireCancellation(event.payload);
        if (cancellation && (await applyOrderCancellation(organizationId, "sync_service", cancellation))) {
          changed += 1;
        } else {
          skipped += 1;
        }
        continue;
      }
      await upsertNormalizedOrder(normalized);
      changed += 1;
    } else if (event.type === "listing.upserted") {
      if (!isSupportedChannel(channel)) {
        skipped += 1;
        continue;
      }
      if (!isWireListing(event.payload)) {
        console.error("Skipping malformed listing.upserted payload", { organizationId, seq: event.seq });
        skipped += 1;
        continue;
      }
      await applyListingUpserted(organizationId, channel, event.payload, now);
      changed += 1;
    } else if (event.type === "listing.removed") {
      if (!isSupportedChannel(channel)) {
        skipped += 1;
        continue;
      }
      if (!isWireListingRemoved(event.payload)) {
        console.error("Skipping malformed listing.removed payload", { organizationId, seq: event.seq });
        skipped += 1;
        continue;
      }
      await applyListingRemoved(organizationId, channel, event.payload);
      changed += 1;
    } else if (
      event.type === "connection.status_changed" ||
      event.type === "connection.issue_opened" ||
      event.type === "connection.issue_resolved"
    ) {
      // Recognized, no-op beyond last_event_at below -- see file doc comment.
    } else {
      console.error("Skipping unknown sync service event type", { organizationId, type: event.type });
      skipped += 1;
    }
  }

  const advancedRows = await db
    .update(syncServiceConnections)
    .set({
      cursor: nextCursor,
      lastPulledAt: now,
      ...(lastEventAt ? { lastEventAt } : {}),
    })
    .where(
      and(
        eq(syncServiceConnections.id, origin.connectionId),
        eq(syncServiceConnections.cursor, origin.cursor),
        eq(syncServiceConnections.feedEpoch, origin.feedEpoch)
      )
    )
    .returning({ id: syncServiceConnections.id });

  return { changed, skipped, advanced: advancedRows.length > 0 };
}
