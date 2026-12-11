import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { getTestDb, truncateAll, createTestOrganization } from "../helpers/sync-service-db";
import { loadOrderOwnership, removeShipStationConnection, setChannelOrderOwner } from "@/lib/order-ownership";
import { channelEnum, channelOrderOwners, shipstationConnections, syncServiceConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../helpers/sync-service-db");
  return { db: getTestDb().db };
});

const { db, client } = getTestDb();

afterAll(async () => {
  await client.end();
});

async function connectShipStation(organizationId: string) {
  await db.insert(shipstationConnections).values({
    organizationId,
    apiKey: "enc:v1:test",
    apiSecret: "enc:v1:test",
  });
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

describe("loadOrderOwnership", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  it("gives every channel to the sync service when ShipStation is not connected", async () => {
    const org = await createTestOrganization(db);

    const ownerOf = await loadOrderOwnership(org.id);

    expect(ownerOf("amazon")).toBe("sync_service");
    expect(ownerOf("walmart")).toBe("sync_service");
  });

  it("gives every channel to ShipStation while it is connected and no owner is set", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);

    const ownerOf = await loadOrderOwnership(org.id);

    expect(ownerOf("amazon")).toBe("shipstation");
    expect(ownerOf("etsy")).toBe("shipstation");
  });

  it("lets an explicit owner override the ShipStation default for that channel only", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    await db.insert(channelOrderOwners).values({ organizationId: org.id, channel: "etsy", owner: "sync_service" });

    const ownerOf = await loadOrderOwnership(org.id);

    expect(ownerOf("etsy")).toBe("sync_service");
    expect(ownerOf("amazon")).toBe("shipstation");
  });
});

describe("setChannelOrderOwner", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  it("rewinds the sync service cursor when a channel moves to the sync service, so skipped orders replay", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    const connection = await connectSyncService(org.id, 500);

    const result = await setChannelOrderOwner(org.id, "etsy", "sync_service");

    expect(result).toEqual({ previousOwner: "shipstation", owner: "sync_service", replayQueued: true });
    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.cursor).toBe(0);
    expect(updated?.feedEpoch).toBe(connection.feedEpoch + 1);
    const ownerOf = await loadOrderOwnership(org.id);
    expect(ownerOf("etsy")).toBe("sync_service");
  });

  it("does not rewind the cursor when the sync service already owned the channel", async () => {
    const org = await createTestOrganization(db);
    const connection = await connectSyncService(org.id, 500);

    const result = await setChannelOrderOwner(org.id, "etsy", "sync_service");

    expect(result.replayQueued).toBe(false);
    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.cursor).toBe(500);
    expect(updated?.feedEpoch).toBe(connection.feedEpoch);
  });

  it("updates an existing owner row instead of adding a second one", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);

    await setChannelOrderOwner(org.id, "etsy", "sync_service");
    const result = await setChannelOrderOwner(org.id, "etsy", "shipstation");

    expect(result).toEqual({ previousOwner: "sync_service", owner: "shipstation", replayQueued: false });
    const rows = await db.select().from(channelOrderOwners).where(eq(channelOrderOwners.organizationId, org.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].owner).toBe("shipstation");
  });
});

describe("removeShipStationConnection", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  it("hands every ShipStation-owned channel to the sync service and rewinds the cursor so skipped orders replay", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    const connection = await connectSyncService(org.id, 500);
    await db.insert(channelOrderOwners).values({ organizationId: org.id, channel: "walmart", owner: "sync_service" });

    const result = await removeShipStationConnection(org.id);

    expect(result.replayQueued).toBe(true);
    expect(result.handedOff).toContain("amazon");
    expect(result.handedOff).toContain("etsy");
    expect(result.handedOff).not.toContain("walmart");
    const owners = await db.select().from(channelOrderOwners).where(eq(channelOrderOwners.organizationId, org.id));
    expect(owners.every((row) => row.owner === "sync_service")).toBe(true);
    expect(owners.map((row) => row.channel)).toEqual(expect.arrayContaining(["amazon", "etsy", "walmart"]));
    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.cursor).toBe(0);
    expect(updated?.feedEpoch).toBe(connection.feedEpoch + 1);
    const remaining = await db.select().from(shipstationConnections).where(eq(shipstationConnections.organizationId, org.id));
    expect(remaining).toHaveLength(0);
  });

  it("does not rewind the cursor when the sync service already owned every channel", async () => {
    const org = await createTestOrganization(db);
    await connectShipStation(org.id);
    const connection = await connectSyncService(org.id, 500);
    await db.insert(channelOrderOwners).values(
      channelEnum.enumValues.map((channel) => ({ organizationId: org.id, channel, owner: "sync_service" as const }))
    );

    const result = await removeShipStationConnection(org.id);

    expect(result).toEqual({ handedOff: [], replayQueued: false });
    const updated = await db.query.syncServiceConnections.findFirst({ where: eq(syncServiceConnections.id, connection.id) });
    expect(updated?.cursor).toBe(500);
    const remaining = await db.select().from(shipstationConnections).where(eq(shipstationConnections.organizationId, org.id));
    expect(remaining).toHaveLength(0);
  });
});
