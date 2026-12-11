import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { getTestDb, truncateAll, createTestOrganization } from "../helpers/sync-service-db";
import { retireShadowedShipStationOrders } from "@/lib/order-retire";
import { channelOrderOwners, orderLineItems, orders, shipstationConnections } from "@/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../helpers/sync-service-db");
  return { db: getTestDb().db };
});

const { db, client } = getTestDb();
const ORDERED_AT = new Date("2026-09-20T12:00:00Z");

afterAll(async () => {
  await client.end();
});

async function insertOrder(
  organizationId: string,
  values: { source: "shipstation" | "sync_service"; channel?: "etsy" | "amazon"; externalOrderId: string; orderNumber: string; totalPrice?: string }
) {
  const [order] = await db
    .insert(orders)
    .values({
      id: createId(),
      organizationId,
      source: values.source,
      channel: values.channel ?? "etsy",
      externalOrderId: values.externalOrderId,
      orderNumber: values.orderNumber,
      totalPrice: values.totalPrice ?? "19.99",
      currency: "USD",
      orderedAt: ORDERED_AT,
    })
    .returning();
  await db.insert(orderLineItems).values({
    id: createId(),
    orderId: order.id,
    sku: "WID-1",
    quantity: 1,
    price: order.totalPrice,
    title: "Widget",
  });
  return order;
}

async function cutOverEtsy(organizationId: string) {
  await db.insert(shipstationConnections).values({ organizationId, apiKey: "enc:v1:test", apiSecret: "enc:v1:test" });
  await db.insert(channelOrderOwners).values({ organizationId, channel: "etsy", owner: "sync_service" });
}

async function sourcesOf(organizationId: string) {
  const rows = await db.select().from(orders).where(eq(orders.organizationId, organizationId));
  return rows.map((row) => `${row.source}:${row.orderNumber}`).sort();
}

describe("retireShadowedShipStationOrders", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  it("refuses while ShipStation still owns the channel", async () => {
    const org = await createTestOrganization(db);
    await db.insert(shipstationConnections).values({ organizationId: org.id, apiKey: "enc:v1:test", apiSecret: "enc:v1:test" });

    await expect(retireShadowedShipStationOrders(org.id, "etsy", { confirm: true })).rejects.toThrow(/owned by shipstation/);
  });

  it("reports matches without deleting anything unless confirmed", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    await insertOrder(org.id, { source: "shipstation", externalOrderId: "555", orderNumber: "3141592653" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "3141592653", orderNumber: "3141592653" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: false });

    expect(result.applied).toBe(false);
    expect(result.matched).toHaveLength(1);
    expect(result.matched[0]).toMatchObject({ orderNumber: "3141592653", matchedOn: "order_number", totalsMatch: true });
    expect(await sourcesOf(org.id)).toEqual(["shipstation:3141592653", "sync_service:3141592653"]);
  });

  it("deletes matched ShipStation copies and their line items when confirmed, keeping unmatched history", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    const shadowed = await insertOrder(org.id, { source: "shipstation", externalOrderId: "555", orderNumber: "3141592653" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "3141592653", orderNumber: "3141592653" });
    await insertOrder(org.id, { source: "shipstation", externalOrderId: "556", orderNumber: "2718281828" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: true });

    expect(result.applied).toBe(true);
    expect(result.matched).toHaveLength(1);
    expect(result.unmatched.map((order) => order.orderNumber)).toEqual(["2718281828"]);
    expect(await sourcesOf(org.id)).toEqual(["shipstation:2718281828", "sync_service:3141592653"]);
    const orphanedLines = await db.select().from(orderLineItems).where(eq(orderLineItems.orderId, shadowed.id));
    expect(orphanedLines).toHaveLength(0);
  });

  it("matches a ShipStation order number against the sync service's external order id", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    await insertOrder(org.id, { source: "shipstation", externalOrderId: "555", orderNumber: "3141592653" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "3141592653", orderNumber: "#1001" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: false });

    expect(result.matched[0]).toMatchObject({ matchedOn: "external_order_id" });
  });

  it("flags a total mismatch on a matched pair", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    await insertOrder(org.id, { source: "shipstation", externalOrderId: "555", orderNumber: "3141592653", totalPrice: "24.99" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "3141592653", orderNumber: "3141592653" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: false });

    expect(result.matched[0]).toMatchObject({ totalsMatch: false, shipstationTotal: "24.99", syncServiceTotal: "19.99" });
  });

  it("leaves a ShipStation order alone when it matches more than one sync service order", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    await insertOrder(org.id, { source: "shipstation", externalOrderId: "555", orderNumber: "3141592653" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "3141592653", orderNumber: "X" });
    await insertOrder(org.id, { source: "sync_service", externalOrderId: "Y", orderNumber: "3141592653" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: true });

    expect(result.matched).toHaveLength(0);
    expect(result.ambiguous.map((order) => order.orderNumber)).toEqual(["3141592653"]);
    expect(await sourcesOf(org.id)).toContain("shipstation:3141592653");
  });

  it("only looks at the requested channel", async () => {
    const org = await createTestOrganization(db);
    await cutOverEtsy(org.id);
    await insertOrder(org.id, { source: "shipstation", channel: "amazon", externalOrderId: "557", orderNumber: "113-1" });
    await insertOrder(org.id, { source: "sync_service", channel: "amazon", externalOrderId: "113-1", orderNumber: "113-1" });

    const result = await retireShadowedShipStationOrders(org.id, "etsy", { confirm: true });

    expect(result.matched).toHaveLength(0);
    const amazon = await db.select().from(orders).where(and(eq(orders.organizationId, org.id), eq(orders.channel, "amazon")));
    expect(amazon).toHaveLength(2);
  });
});
