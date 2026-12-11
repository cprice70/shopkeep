import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { getTestDb, truncateAll, createTestOrganization } from "../helpers/sync-service-db";
import { pullAndApply } from "@/lib/sync-service-pull";
import { applyFeedPage } from "@/lib/sync-service-apply";
import { setChannelOrderOwner } from "@/lib/order-ownership";
import { orders, shipstationConnections, syncServiceConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import type { FeedEvent } from "@/lib/sync-service-types";

// Races between the ownership flip's cursor rewind and feed pulls, against
// the real database. Only the feed itself (HTTP) is faked.

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../helpers/sync-service-db");
  return { db: getTestDb().db };
});

const mockPull = vi.fn();
vi.mock("@/lib/sync-service-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sync-service-client")>("@/lib/sync-service-client");
  return { ...actual, createFeedClient: () => ({ pull: mockPull }) };
});

vi.mock("@/lib/credential-encryption", () => ({
  decryptCredential: (value: string) => value.replace("enc:v1:", ""),
}));

const { db, client } = getTestDb();
const NOW = new Date("2026-09-26T12:00:00Z");

afterAll(async () => {
  await client.end();
});

function etsyOrder(seq: number, externalOrderId: string): FeedEvent {
  return {
    seq,
    type: "order.upserted",
    channel: "etsy",
    connectionId: "c1",
    externalAccountId: "a1",
    occurredAt: NOW.toISOString(),
    payload: {
      externalOrderId,
      orderNumber: externalOrderId,
      financialStatus: "paid",
      fulfillmentStatus: null,
      totalPrice: "19.99",
      currency: "USD",
      orderedAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      cancelledAt: null,
      lines: [
        { lineId: "l1", sku: "WID-1", externalId: null, externalVariantId: null, quantity: 1, price: "19.99", title: "Widget", action: "sale", fulfillment: null },
      ],
    },
  };
}

/** Serves `events` the way the feed does: everything after the cursor, oldest first. */
function serveFeed(organizationId: string, events: FeedEvent[]) {
  return async (cursor: number, limit: number) => {
    const page = events.filter((event) => event.seq > cursor).slice(0, limit);
    return { events: page, nextCursor: page.at(-1)?.seq ?? cursor, remoteTenantId: organizationId };
  };
}

async function connectShipStation(organizationId: string) {
  await db.insert(shipstationConnections).values({ organizationId, apiKey: "enc:v1:test", apiSecret: "enc:v1:test" });
}

async function connectSyncService(organizationId: string, cursor: number) {
  const [connection] = await db
    .insert(syncServiceConnections)
    .values({
      id: createId(),
      organizationId,
      serviceUrl: "https://sync.example.com",
      subscriptionId: "sub-1",
      pullToken: "enc:v1:test",
      signingSecret: "enc:v1:test",
      cursor,
    })
    .returning();
  return connection;
}

async function reload(connectionId: string) {
  const row = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connectionId) });
  if (!row) throw new Error("connection disappeared");
  return row;
}

async function storedOrderIds(organizationId: string) {
  const rows = await db.select().from(orders).where(eq(orders.organizationId, organizationId));
  return rows.map((row) => row.externalOrderId).sort();
}

describe("sync service cursor vs. ownership flip", () => {
  beforeEach(async () => {
    await truncateAll(client);
    mockPull.mockReset();
  });

  it("keeps the flip's rewind when it commits between fetching a page and writing its cursor", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    const connection = await connectSyncService(org.id, 400);
    const feed = serveFeed(org.id, [etsyOrder(5, "SKIPPED-1"), etsyOrder(401, "NEW-1")]);

    // The flip lands while the pull holds page 400->401 in memory.
    mockPull.mockImplementationOnce(async (cursor: number, limit: number) => {
      const page = await feed(cursor, limit);
      await setChannelOrderOwner(org.id, "etsy", "sync_service");
      return page;
    });

    const result = await pullAndApply(connection);

    expect(result.failed).toBe(false);
    const after = await reload(connection.id);
    expect(after.cursor).toBe(0);
    expect(after.feedEpoch).toBe(connection.feedEpoch + 1);

    // The next trigger replays from 0 and picks up the order skipped under ShipStation.
    mockPull.mockImplementation(feed);
    await pullAndApply(after);

    expect((await reload(connection.id)).cursor).toBe(401);
    expect(await storedOrderIds(org.id)).toEqual(["NEW-1", "SKIPPED-1"]);
  });

  it("rejects a stale page's cursor write even when the rewind leaves the cursor where the page started", async () => {
    // A pull that started at cursor 0 (and read ownership before the flip)
    // would pass a cursor-only compare-and-set; the epoch is what catches it.
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    const connection = await connectSyncService(org.id, 0);
    const origin = { connectionId: connection.id, cursor: connection.cursor, feedEpoch: connection.feedEpoch };

    await setChannelOrderOwner(org.id, "etsy", "sync_service");
    const applied = await applyFeedPage(origin, org.id, [], 401, NOW);

    expect(applied.advanced).toBe(false);
    const after = await reload(connection.id);
    expect(after.cursor).toBe(0);
    expect(after.lastPulledAt).toBeNull();
  });

  it("lets only one of two concurrent pulls from the same cursor advance it", async () => {
    const org = await createTestOrganization(db);
    const connection = await connectSyncService(org.id, 100);
    const origin = { connectionId: connection.id, cursor: 100, feedEpoch: connection.feedEpoch };

    const first = await applyFeedPage(origin, org.id, [etsyOrder(150, "A")], 150, NOW);
    const second = await applyFeedPage(origin, org.id, [etsyOrder(120, "B")], 120, NOW);

    expect(first.advanced).toBe(true);
    expect(second.advanced).toBe(false);
    expect((await reload(connection.id)).cursor).toBe(150);
  });
});
