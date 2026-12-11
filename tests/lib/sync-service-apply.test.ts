import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  getTestDb,
  truncateAll,
  createTestOrganization,
  createTestProduct,
  createTestProductChannel,
} from "../helpers/sync-service-db";
import { applyFeedPage } from "@/lib/sync-service-apply";
import { channelOrderOwners, orders, productChannels, shipstationConnections, syncServiceConnections, syncServiceListings } from "@/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import type { FeedEvent } from "@/lib/sync-service-types";
import { setChannelOrderOwner } from "@/lib/order-ownership";

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../helpers/sync-service-db");
  return { db: getTestDb().db };
});

const { db, client } = getTestDb();
const NOW = new Date("2026-09-22T12:00:00Z");

function orderEvent(overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    seq: 1,
    type: "order.upserted",
    channel: "etsy",
    connectionId: "c1",
    externalAccountId: "a1",
    occurredAt: NOW.toISOString(),
    payload: {
      externalOrderId: "ETSY-1",
      orderNumber: "1001",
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
    ...overrides,
  };
}

async function connectShipStation(organizationId: string) {
  await db.insert(shipstationConnections).values({
    organizationId,
    apiKey: "enc:v1:test",
    apiSecret: "enc:v1:test",
  });
}

function listingEvent(): FeedEvent {
  return {
    seq: 2,
    type: "listing.upserted",
    channel: "etsy",
    connectionId: "c1",
    externalAccountId: "a1",
    occurredAt: NOW.toISOString(),
    payload: {
      externalSku: "WID-1",
      externalVariantId: "v1",
      externalId: "ext-1",
      title: "Widget",
      barcode: null,
      status: "active",
      quantity: 3,
      fulfillmentType: null,
      updatedAt: NOW.toISOString(),
    },
  };
}

async function createConnection(organizationId: string) {
  const [connection] = await db
    .insert(syncServiceConnections)
    .values({
      id: createId(),
      organizationId,
      serviceUrl: "https://sync.example.com",
      subscriptionId: "sub-1",
      pullToken: "enc:v1:test",
      signingSecret: "enc:v1:test",
    })
    .returning();
  return connection;
}

function originOf(connection: typeof syncServiceConnections.$inferSelect) {
  return { connectionId: connection.id, cursor: connection.cursor, feedEpoch: connection.feedEpoch };
}

describe("applyFeedPage", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  afterAll(async () => {
    await client.end();
  });

  it("skips order.upserted events for channels ShipStation owns, but still applies listings", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent(), listingEvent()], 5, NOW);

    expect(result.skipped).toBe(1);
    expect(result.changed).toBe(1);
    const stored = await db.select().from(orders).where(eq(orders.organizationId, org.id));
    expect(stored).toHaveLength(0);
    const listings = await db.select().from(syncServiceListings).where(eq(syncServiceListings.organizationId, org.id));
    expect(listings).toHaveLength(1);
  });

  it("applies orders for a channel moved to the sync service while ShipStation keeps the others", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);
    await db.insert(channelOrderOwners).values({ organizationId: org.id, channel: "etsy", owner: "sync_service" });
    const amazonOrder = orderEvent({
      seq: 2,
      channel: "amazon",
      payload: { ...(orderEvent().payload as object), externalOrderId: "AMZ-1" },
    });

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent(), amazonOrder], 5, NOW);

    expect(result).toEqual({ changed: 1, skipped: 1, advanced: true });
    const stored = await db.select().from(orders).where(eq(orders.organizationId, org.id));
    expect(stored.map((order) => order.externalOrderId)).toEqual(["ETSY-1"]);
  });

  it("applies an order.upserted event and counts it as changed", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent()], 5, NOW);

    expect(result).toEqual({ changed: 1, skipped: 0, advanced: true });
    const order = await db.query.orders.findFirst({
      where: and(eq(orders.organizationId, org.id), eq(orders.externalOrderId, "ETSY-1")),
    });
    expect(order?.totalPrice).toBe("19.99");
    expect(order?.source).toBe("sync_service");
  });

  it("applying the same page twice leaves the order count unchanged", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const events = [orderEvent()];

    await applyFeedPage(originOf(connection), org.id, events, 5, NOW);
    await applyFeedPage(originOf(connection), org.id, events, 5, NOW);

    const allOrders = await db.query.orders.findMany({ where: eq(orders.organizationId, org.id) });
    expect(allOrders).toHaveLength(1);
  });

  it("skips (and counts) an order event with an unsupported channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ channel: "in_person" })], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("skips (and counts) an order event with null money", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const event = orderEvent({ payload: { ...(orderEvent().payload as object), totalPrice: null, currency: null } });

    const result = await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("skips (and counts) an order event whose payload has no lines array, instead of throwing", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const { lines: _lines, ...withoutLines } = orderEvent().payload as Record<string, unknown>;

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ payload: withoutLines })], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.cursor).toBe(5);
  });

  it("skips a malformed order without blocking the good events around it", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const good = orderEvent();
    const bad = orderEvent({ seq: 2, payload: { externalOrderId: "ETSY-BAD" } });
    const good2 = orderEvent({ seq: 3, payload: { ...(good.payload as object), externalOrderId: "ETSY-2" } });

    const result = await applyFeedPage(originOf(connection), org.id, [good, bad, good2], 5, NOW);

    expect(result).toEqual({ changed: 2, skipped: 1, advanced: true });
  });

  it("skips (and counts) a listing.upserted payload with no externalSku", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const event: FeedEvent = { ...orderEvent(), type: "listing.upserted", payload: { externalVariantId: "v1", quantity: 1 } };

    const result = await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("does not write an unparseable occurredAt into last_event_at", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    await applyFeedPage(originOf(connection), org.id, [orderEvent({ occurredAt: "not a date" })], 5, NOW);

    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.lastEventAt).toBeNull();
    expect(updated?.cursor).toBe(5);
  });

  it("stores a cancelled order's cancelled_at", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const cancelled = orderEvent({ payload: { ...(orderEvent().payload as object), cancelledAt: "2026-09-22T01:00:00.000Z" } });

    await applyFeedPage(originOf(connection), org.id, [cancelled], 5, NOW);

    const order = await db.query.orders.findFirst({ where: and(eq(orders.organizationId, org.id), eq(orders.externalOrderId, "ETSY-1")) });
    expect(order?.cancelledAt).toEqual(new Date("2026-09-22T01:00:00.000Z"));
  });

  // Amazon can clear the whole order total, not just line prices, once an
  // order is cancelled (seen on a real order, 2026-11-20).
  function cancelledWithoutMoney(): FeedEvent {
    return orderEvent({
      seq: 2,
      payload: {
        ...(orderEvent().payload as object),
        fulfillmentStatus: "CANCELLED",
        totalPrice: null,
        currency: null,
        cancelledAt: "2026-09-22T01:00:00.000Z",
        lines: [
          { lineId: "l1", sku: "WID-1", externalId: null, externalVariantId: null, quantity: 0, price: null, title: null, action: "cancel", fulfillment: "mfn" },
        ],
      },
    });
  }

  it("cancels a known order whose cancel event carries no total or currency, keeping its money", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await applyFeedPage(originOf(connection), org.id, [orderEvent()], 1, NOW);

    const result = await applyFeedPage({ ...originOf(connection), cursor: 1 }, org.id, [cancelledWithoutMoney()], 2, NOW);

    expect(result).toMatchObject({ changed: 1, skipped: 0 });
    const order = await db.query.orders.findFirst({ where: and(eq(orders.organizationId, org.id), eq(orders.externalOrderId, "ETSY-1")) });
    expect(order?.fulfillmentStatus).toBe("CANCELLED");
    expect(order?.cancelledAt).toEqual(new Date("2026-09-22T01:00:00.000Z"));
    expect(order?.totalPrice).toBe("19.99");
    expect(order?.currency).toBe("USD");
  });

  it("skips a moneyless cancel for an order it has never seen", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [cancelledWithoutMoney()], 2, NOW);

    expect(result).toMatchObject({ changed: 0, skipped: 1 });
    const order = await db.query.orders.findFirst({ where: and(eq(orders.organizationId, org.id), eq(orders.externalOrderId, "ETSY-1")) });
    expect(order).toBeUndefined();
  });

  it("still skips a moneyless event that is not a cancel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await applyFeedPage(originOf(connection), org.id, [orderEvent()], 1, NOW);
    const moneyless = orderEvent({ seq: 2, payload: { ...(orderEvent().payload as object), totalPrice: null, fulfillmentStatus: "SHIPPED" } });

    const result = await applyFeedPage({ ...originOf(connection), cursor: 1 }, org.id, [moneyless], 2, NOW);

    expect(result).toMatchObject({ changed: 0, skipped: 1 });
    const order = await db.query.orders.findFirst({ where: and(eq(orders.organizationId, org.id), eq(orders.externalOrderId, "ETSY-1")) });
    expect(order?.fulfillmentStatus).toBeNull();
  });

  it("applies a listing.upserted event", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const product = await createTestProduct(db, org.id, { sku: "WID-2" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", qtyOnHand: 0 });

    const event: FeedEvent = {
      seq: 2,
      type: "listing.upserted",
      channel: "etsy",
      connectionId: "c1",
      externalAccountId: "a1",
      occurredAt: NOW.toISOString(),
      payload: {
        externalSku: "WID-2",
        externalVariantId: "v1",
        externalId: "ext-2",
        title: "Widget 2",
        barcode: null,
        status: "active",
        quantity: 3,
        fulfillmentType: null,
        updatedAt: NOW.toISOString(),
      },
    };

    const result = await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    expect(result).toEqual({ changed: 1, skipped: 0, advanced: true });
    const listing = await db.query.syncServiceListings.findFirst({
      where: and(eq(syncServiceListings.organizationId, org.id), eq(syncServiceListings.externalSku, "WID-2")),
    });
    expect(listing?.productId).toBe(product.id);
  });

  it("does not count a connection.status_changed event as changed or skipped", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const event: FeedEvent = {
      seq: 3,
      type: "connection.status_changed",
      channel: "amazon",
      connectionId: "c1",
      externalAccountId: "a1",
      occurredAt: NOW.toISOString(),
      payload: { status: "degraded" },
    };

    const result = await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 0, advanced: true });
  });

  it("advances the connection's cursor, last_pulled_at, and last_event_at", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    await applyFeedPage(originOf(connection), org.id, [orderEvent()], 42, NOW);

    const updated = await db.query.syncServiceConnections.findFirst({
      where: eq(syncServiceConnections.id, connection.id),
    });
    expect(updated?.cursor).toBe(42);
    expect(updated?.lastPulledAt).toEqual(NOW);
    expect(updated?.lastEventAt).toEqual(new Date(orderEvent().occurredAt));
  });

  it("advances cursor and last_pulled_at even for an empty page", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [], 7, NOW);

    expect(result).toEqual({ changed: 0, skipped: 0, advanced: true });
    const updated = await db.query.syncServiceConnections.findFirst({
      where: eq(syncServiceConnections.id, connection.id),
    });
    expect(updated?.cursor).toBe(7);
    expect(updated?.lastPulledAt).toEqual(NOW);
  });

  it("marks a product's walmart channel active from a PUBLISHED listing", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const product = await createTestProduct(db, org.id, { sku: "1722" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "walmart", qtyOnHand: 0, status: "inactive" });
    const event: FeedEvent = {
      ...listingEvent(),
      channel: "walmart",
      payload: {
        externalSku: "1722",
        externalVariantId: "1722",
        externalId: "5XJ0Q1N8KJ3P",
        title: "Yorkie Eyeglass Holder (Black&Gold)",
        barcode: "00012345678905",
        status: "PUBLISHED",
        quantity: 7,
        fulfillmentType: null,
        updatedAt: NOW.toISOString(),
      },
    };

    const result = await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    expect(result).toEqual({ changed: 1, skipped: 0, advanced: true });
    const walmart = await db.query.productChannels.findFirst({
      where: and(eq(productChannels.productId, product.id), eq(productChannels.channel, "walmart")),
    });
    expect(walmart).toMatchObject({ status: "active", qtyOnHand: 7 });
  });

  it("skips walmart orders while ShipStation owns the channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ channel: "walmart" })], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("marks a product's shopify channel active from an ACTIVE listing", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "shopify", qtyOnHand: 0, status: "inactive" });
    const event: FeedEvent = {
      ...listingEvent(),
      channel: "shopify",
      payload: {
        externalSku: "WID-1",
        externalVariantId: "gid://shopify/ProductVariant/7001",
        externalId: "gid://shopify/Product/6001",
        title: "Widget",
        barcode: null,
        status: "ACTIVE",
        quantity: 4,
        fulfillmentType: null,
        updatedAt: NOW.toISOString(),
      },
    };

    await applyFeedPage(originOf(connection), org.id, [event], 5, NOW);

    const shopify =await db.query.productChannels.findFirst({
      where: and(eq(productChannels.productId, product.id), eq(productChannels.channel, "shopify")),
    });
    expect(shopify).toMatchObject({ status: "active", qtyOnHand: 4 });
  });

  it("skips shopify orders while ShipStation owns the channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ channel: "shopify" })], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("skips tiktok orders while ShipStation owns the channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ channel: "tiktok" })], 5, NOW);

    expect(result).toEqual({ changed: 0, skipped: 1, advanced: true });
  });

  it("applies tiktok orders once the sync service owns the channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await createConnection(org.id);
    await connectShipStation(org.id);
    await setChannelOrderOwner(org.id, "tiktok", "sync_service");

    const result = await applyFeedPage(originOf(connection), org.id, [orderEvent({ channel: "tiktok" })], 5, NOW);

    expect(result).toMatchObject({ changed: 1, skipped: 0 });
  });
});
