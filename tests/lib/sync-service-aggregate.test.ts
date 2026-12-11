import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import {
  getTestDb,
  truncateAll,
  createTestOrganization,
  createTestProduct,
  createTestProductChannel,
} from "../helpers/sync-service-db";
import { applyListingUpserted, applyListingRemoved } from "@/lib/sync-service-aggregate";
import { productChannels, syncServiceListings } from "@/drizzle/schema";
import { and, eq } from "drizzle-orm";
import type { WireListing } from "@/lib/sync-service-types";

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../helpers/sync-service-db");
  return { db: getTestDb().db };
});

const { db, client } = getTestDb();
const NOW = new Date("2026-09-22T12:00:00Z");

function wireListing(overrides: Partial<WireListing> = {}): WireListing {
  return {
    externalSku: "WID-1",
    externalVariantId: "v1",
    externalId: "ext-1",
    title: "Widget",
    barcode: null,
    status: "active",
    quantity: 5,
    fulfillmentType: null,
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

async function getProductChannel(organizationId: string, productId: string, channel: "amazon" | "etsy") {
  return db.query.productChannels.findFirst({
    where: and(eq(productChannels.organizationId, organizationId), eq(productChannels.productId, productId), eq(productChannels.channel, channel)),
  });
}

describe("sync service listing apply + aggregate", () => {
  beforeEach(async () => {
    await truncateAll(client);
  });

  afterAll(async () => {
    await client.end();
  });

  it("a matched listing updates an existing product_channels row's qty_on_hand", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", qtyOnHand: 0 });

    await applyListingUpserted(org.id, "etsy", wireListing({ quantity: 7 }), NOW);

    const row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(7);
    expect(row?.status).toBe("active");
    expect(row?.externalProductId).toBe("ext-1");
  });

  it("five variations sharing a SKU sum to one qty_on_hand, and changing one changes the total by that delta", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", qtyOnHand: 0 });

    for (let i = 0; i < 5; i++) {
      await applyListingUpserted(org.id, "etsy", wireListing({ externalVariantId: `v${i}`, quantity: 2 }), NOW);
    }

    let row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(10);

    await applyListingUpserted(org.id, "etsy", wireListing({ externalVariantId: "v0", quantity: 9 }), NOW);

    row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(17); // 9 + 2 + 2 + 2 + 2
  });

  it("an FBA listing with quantity null contributes nothing and does not zero the product", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", qtyOnHand: 0 });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "v-mfn", quantity: 3 }), NOW);
    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "v-fba", quantity: null }), NOW);

    const row = await getProductChannel(org.id, product.id, "amazon");
    expect(row?.qtyOnHand).toBe(3);
  });

  it("an FBA-only product keeps its existing qty_on_hand instead of being zeroed", async () => {
    // Amazon doesn't report FBA stock through the listings API, so a null
    // quantity means "unknown", not zero. With no listing that reports a
    // quantity there is nothing to sum, and the merchant's own number stays.
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", qtyOnHand: 7, status: "inactive" });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "v-fba", quantity: null, status: "BUYABLE" }), NOW);

    const row = await getProductChannel(org.id, product.id, "amazon");
    expect(row?.qtyOnHand).toBe(7);
    expect(row?.status).toBe("active");
    expect(row?.externalProductId).toBe("ext-1");
  });

  it("a quantity-reporting listing arriving after an FBA-only one takes over qty_on_hand", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", qtyOnHand: 7 });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "v-fba", quantity: null }), NOW);
    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "v-mfn", quantity: 3 }), NOW);

    expect((await getProductChannel(org.id, product.id, "amazon"))?.qtyOnHand).toBe(3);
  });

  it("a listing matching no product stays in the mirror with product_id null and feeds no aggregate", async () => {
    const org = await createTestOrganization(db);

    await applyListingUpserted(org.id, "etsy", wireListing({ externalSku: "NO-MATCH" }), NOW);

    const listing = await db.query.syncServiceListings.findFirst({
      where: and(eq(syncServiceListings.organizationId, org.id), eq(syncServiceListings.externalSku, "NO-MATCH")),
    });
    expect(listing?.productId).toBeNull();
  });

  it("an empty externalSku never matches a product", async () => {
    const org = await createTestOrganization(db);
    await createTestProduct(db, org.id, { sku: "" });

    await applyListingUpserted(org.id, "etsy", wireListing({ externalSku: "" }), NOW);

    const listing = await db.query.syncServiceListings.findFirst({
      where: and(eq(syncServiceListings.organizationId, org.id), eq(syncServiceListings.externalSku, "")),
    });
    expect(listing?.productId).toBeNull();
  });

  it("a removal drops that listing out of the sum", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", qtyOnHand: 0 });

    await applyListingUpserted(org.id, "etsy", wireListing({ externalVariantId: "v1", quantity: 4 }), NOW);
    await applyListingUpserted(org.id, "etsy", wireListing({ externalVariantId: "v2", quantity: 6 }), NOW);

    let row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(10);

    await applyListingRemoved(org.id, "etsy", { externalSku: "WID-1", externalVariantId: "v1", removedAt: NOW.toISOString() });

    row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(6);
  });

  it("removing the last listing zeroes qty_on_hand rather than leaving it stale", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", qtyOnHand: 0 });

    await applyListingUpserted(org.id, "etsy", wireListing({ quantity: 4 }), NOW);
    await applyListingRemoved(org.id, "etsy", { externalSku: "WID-1", externalVariantId: "v1", removedAt: NOW.toISOString() });

    const row = await getProductChannel(org.id, product.id, "etsy");
    expect(row?.qtyOnHand).toBe(0);
    expect(row?.status).toBe("inactive");
  });

  it("removing a listing that was never seen is a no-op, not an error", async () => {
    const org = await createTestOrganization(db);
    await expect(
      applyListingRemoved(org.id, "etsy", { externalSku: "NEVER-SEEN", externalVariantId: "v1", removedAt: NOW.toISOString() })
    ).resolves.toBeUndefined();
  });

  it("an Amazon BUYABLE listing makes the product channel active", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", status: "inactive" });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "", status: "BUYABLE,DISCOVERABLE" }), NOW);

    expect((await getProductChannel(org.id, product.id, "amazon"))?.status).toBe("active");
  });

  it("an Amazon DISCOVERABLE-only listing (findable but not buyable) is inactive", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", status: "active" });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "", status: "DISCOVERABLE" }), NOW);

    expect((await getProductChannel(org.id, product.id, "amazon"))?.status).toBe("inactive");
  });

  it("an Amazon listing with a null status (inactive or suppressed) is inactive", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "amazon", status: "active" });

    await applyListingUpserted(org.id, "amazon", wireListing({ externalVariantId: "", status: null }), NOW);

    expect((await getProductChannel(org.id, product.id, "amazon"))?.status).toBe("inactive");
  });

  it("an Etsy sold_out listing is not active", async () => {
    const org = await createTestOrganization(db);
    const product = await createTestProduct(db, org.id, { sku: "WID-1" });
    await createTestProductChannel(db, { organizationId: org.id, productId: product.id, channel: "etsy", status: "active" });

    await applyListingUpserted(org.id, "etsy", wireListing({ status: "sold_out", quantity: 0 }), NOW);

    expect((await getProductChannel(org.id, product.id, "etsy"))?.status).toBe("inactive");
  });
});
