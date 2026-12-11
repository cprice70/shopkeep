import { describe, it, expect, vi, beforeEach } from "vitest";
import { syncShopifyProduct, removeShopifyChannelListing } from "@/lib/shopify-sync";
import { db } from "@/lib/db";
import { productChannels } from "@/drizzle/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { ShopifyProduct } from "@/lib/shopify-client";

const mockValuesReturning = vi.fn();
const mockValues = vi.fn(() => ({ returning: mockValuesReturning }));
const mockSet = vi.fn(() => ({ where: vi.fn().mockResolvedValue(undefined) }));
const mockDeleteWhere = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      products: { findFirst: vi.fn() },
      productChannels: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => ({
      values: mockValues,
    })),
    update: vi.fn(() => ({ set: mockSet })),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
  },
}));

const shopifyProduct: ShopifyProduct = {
  id: 1001,
  title: "Widget",
  body_html: "<p>A widget</p>",
  product_type: "Gadgets",
  variants: [{ sku: "WID-1", price: "19.99", inventory_quantity: 42 }],
};

describe("syncShopifyProduct", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a new product and shopify channel listing when no match exists", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-product-id" }]);
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-channel-id" }]);

    await syncShopifyProduct("org-1", shopifyProduct);

    expect(db.insert).toHaveBeenCalledTimes(2);
    expect(db.update).not.toHaveBeenCalled();

    // Verify product insert payload
    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        organizationId: "org-1",
        name: "Widget",
        sku: "WID-1",
        description: "<p>A widget</p>",
        category: "Gadgets",
      })
    );

    // Verify channel insert payload
    expect(mockValues).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        organizationId: "org-1",
        channel: "shopify",
        salePrice: "19.99",
        qtyOnHand: 42,
        reorderThreshold: 0,
        status: "active",
        externalProductId: "1001",
      })
    );
  });

  it("updates an existing product and channel listing when SKU matches", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-product-id" });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-channel-id" });

    await syncShopifyProduct("org-1", shopifyProduct);

    expect(db.update).toHaveBeenCalledTimes(2);
    expect(db.insert).not.toHaveBeenCalled();

    // Verify product update payload
    expect(mockSet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: "Widget",
        description: "<p>A widget</p>",
        category: "Gadgets",
      })
    );

    // Verify channel update payload
    expect(mockSet).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        salePrice: "19.99",
        qtyOnHand: 42,
        externalProductId: "1001",
      })
    );
  });

  it("creates a shopify channel listing on a pre-existing product that has no shopify listing yet", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-product-id" });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-channel-id" }]);

    await syncShopifyProduct("org-1", shopifyProduct);

    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1);

    // Verify product update payload
    expect(mockSet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: "Widget",
        description: "<p>A widget</p>",
        category: "Gadgets",
      })
    );

    // Verify channel insert payload
    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        organizationId: "org-1",
        channel: "shopify",
        salePrice: "19.99",
        qtyOnHand: 42,
        reorderThreshold: 0,
        status: "active",
        externalProductId: "1001",
      })
    );
  });

  it("skips a variant with no SKU", async () => {
    const noSkuProduct: ShopifyProduct = {
      id: 1002,
      title: "No SKU Widget",
      body_html: null,
      product_type: null,
      variants: [{ sku: null, price: "9.99", inventory_quantity: 5 }],
    };

    await syncShopifyProduct("org-1", noSkuProduct);

    expect(db.query.products.findFirst).not.toHaveBeenCalled();
  });

  it("never overwrites reorderThreshold, status, or totalSales on an existing channel listing", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-product-id" });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-channel-id" });

    await syncShopifyProduct("org-1", shopifyProduct);

    const channelUpdateArgs = (mockSet.mock.calls as unknown[][])[1][0];
    expect(channelUpdateArgs).not.toHaveProperty("reorderThreshold");
    expect(channelUpdateArgs).not.toHaveProperty("status");
    expect(channelUpdateArgs).not.toHaveProperty("totalSales");
    expect(channelUpdateArgs).toMatchObject({ salePrice: "19.99", qtyOnHand: 42 });
  });
});

describe("removeShopifyChannelListing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes shopify channel listings by stored Shopify product id", async () => {
    await removeShopifyChannelListing("org-1", 1001);

    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledWith(productChannels);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);

    const whereClause = (mockDeleteWhere.mock.calls as unknown[][])[0][0] as SQL;
    const query = new PgDialect().sqlToQuery(whereClause);
    expect(query.sql).toContain('"product_channels"."organization_id"');
    expect(query.sql).toContain('"product_channels"."channel"');
    expect(query.sql).toContain('"product_channels"."external_product_id"');
    expect(query.params).toEqual(["org-1", "shopify", "1001"]);
  });

  it("does not look products up by SKU", async () => {
    await removeShopifyChannelListing("org-1", 1001);

    expect(db.query.products.findFirst).not.toHaveBeenCalled();
  });
});
