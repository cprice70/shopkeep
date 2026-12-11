import { describe, it, expect, vi, beforeEach } from "vitest";
import { syncShopifyOrder, resolveOrderChannel, backfillOrderChannels } from "@/lib/shopify-orders-sync";
import { db } from "@/lib/db";
import { fetchShopifyOrdersSince } from "@/lib/shopify-client";
import type { ShopifyOrder } from "@/lib/shopify-client";

const mockValuesReturning = vi.fn();
const mockValues = vi.fn(() => ({ returning: mockValuesReturning }));
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockSet = vi.fn(() => ({ where: mockUpdateWhere }));
const mockDeleteWhere = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      orders: { findFirst: vi.fn() },
      products: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => ({ values: mockValues })),
    update: vi.fn(() => ({ set: mockSet })),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
  },
}));

vi.mock("@/lib/shopify-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shopify-client")>();
  return { ...actual, fetchShopifyOrdersSince: vi.fn() };
});

const shopifyOrder: ShopifyOrder = {
  id: 555,
  order_number: 1001,
  financial_status: "paid",
  fulfillment_status: null,
  total_price: "39.98",
  currency: "USD",
  created_at: "2026-07-10T12:00:00Z",
  cancelled_at: null,
  source_name: "web",
  tags: "",
  line_items: [{ sku: "WID-1", quantity: 2, price: "19.99", title: "Widget" }],
};

describe("resolveOrderChannel", () => {
  it("matches a marketplace keyword in source_name", () => {
    expect(resolveOrderChannel({ ...shopifyOrder, source_name: "amazon_marketplace_app" })).toBe(
      "amazon"
    );
  });

  it("matches a marketplace keyword in tags when source_name doesn't match", () => {
    expect(resolveOrderChannel({ ...shopifyOrder, source_name: "web", tags: "Etsy, Priority" })).toBe(
      "etsy"
    );
  });

  it("is case-insensitive", () => {
    expect(resolveOrderChannel({ ...shopifyOrder, source_name: "WALMART-CONNECT" })).toBe("walmart");
  });

  it("falls back to shopify and logs when neither field matches a known marketplace", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(resolveOrderChannel({ ...shopifyOrder, source_name: "web", tags: "" })).toBe("shopify");
    expect(errorSpy).toHaveBeenCalledWith(
      "Could not determine marketplace channel for order, defaulting to shopify",
      expect.objectContaining({ source_name: "web" })
    );

    errorSpy.mockRestore();
  });
});

describe("syncShopifyOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a new order and matched line item when no order exists yet", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "product-1" });

    await syncShopifyOrder("org-1", shopifyOrder);

    expect(db.insert).toHaveBeenCalledTimes(2); // order + 1 line item
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();

    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        organizationId: "org-1",
        source: "shopify",
        channel: "shopify",
        externalOrderId: "555",
        orderNumber: "1001",
        financialStatus: "paid",
        totalPrice: "39.98",
      })
    );

    expect(mockValues).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        orderId: "new-order-id",
        productId: "product-1",
        sku: "WID-1",
        quantity: 2,
        price: "19.99",
      })
    );
  });

  it("updates an existing order and replaces its line items", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-order-id" });
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "product-1" });

    await syncShopifyOrder("org-1", shopifyOrder);

    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1); // just the line item re-insert
  });

  it("records a line item with a null productId when the SKU has no local match", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    await syncShopifyOrder("org-1", shopifyOrder);

    expect(mockValues).toHaveBeenNthCalledWith(2, expect.objectContaining({ productId: null, sku: "WID-1" }));
  });

  it("sets cancelledAt when the order has been cancelled", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const cancelledOrder: ShopifyOrder = { ...shopifyOrder, cancelled_at: "2026-07-11T00:00:00Z" };

    await syncShopifyOrder("org-1", cancelledOrder);

    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ cancelledAt: new Date("2026-07-11T00:00:00Z") })
    );
  });
});

// Drizzle SQL condition objects are circular (columns reference their
// table, which references its columns) and can't be asserted with
// toEqual. Walk the queryChunks tree and collect a flat, ordered sequence
// of column/param tokens (never merging mid-walk — a node's own
// queryChunks and its parent's queryChunks are indistinguishable once
// flattened, so any partial merge gets overwritten by the next level up).
// Each eq(column, value) contributes exactly one column token followed by
// one param token, in that order, so the final flat sequence can be
// zipped pairwise once, at the top, to recover {column, value} pairs.
type Token = { kind: "column"; name: string } | { kind: "param"; value: unknown };

function collectTokens(node: unknown, depth = 0): Token[] {
  if (node == null || depth > 8) return [];
  if (Array.isArray(node)) return node.flatMap((child) => collectTokens(child, depth));

  const candidate = node as Record<string, unknown>;
  if (typeof candidate.name === "string" && candidate.table) {
    return [{ kind: "column", name: candidate.name }];
  }
  if (candidate.value !== undefined && candidate.encoder) {
    return [{ kind: "param", value: candidate.value }];
  }
  if (candidate.queryChunks) {
    return collectTokens(candidate.queryChunks, depth + 1);
  }
  return [];
}

function extractEqConditions(node: unknown): Array<{ column: string; value: unknown }> {
  const tokens = collectTokens(node);
  const pairs: Array<{ column: string; value: unknown }> = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === "column") {
      const next = tokens[i + 1];
      if (next?.kind === "param") {
        pairs.push({ column: token.name, value: next.value });
        i++;
      }
    }
  }

  return pairs;
}

describe("backfillOrderChannels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("corrects an existing row's channel without touching line items", async () => {
    const amazonOrder: ShopifyOrder = { ...shopifyOrder, source_name: "amazon_app" };
    (fetchShopifyOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([amazonOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing-order-id",
      channel: "shopify",
    });

    const result = await backfillOrderChannels("org-1", "shop.myshopify.com", "token");

    expect(db.update).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ channel: "amazon" });
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, updated: 1 });
  });

  it("filters the lookup by source: \"shopify\" as well as externalOrderId, so a ShipStation order with a colliding numeric id is never matched", async () => {
    (fetchShopifyOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shopifyOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    await backfillOrderChannels("org-1", "shop.myshopify.com", "token");

    const call = (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const conditions = extractEqConditions(call.where);

    expect(conditions).toEqual(
      expect.arrayContaining([
        { column: "source", value: "shopify" },
        { column: "external_order_id", value: "555" },
      ])
    );
  });

  it("skips rows whose channel is already correct", async () => {
    const amazonOrder: ShopifyOrder = { ...shopifyOrder, source_name: "amazon_app" };
    (fetchShopifyOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([amazonOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing-order-id",
      channel: "amazon",
    });

    const result = await backfillOrderChannels("org-1", "shop.myshopify.com", "token");

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, updated: 0 });
  });

  it("skips orders with no matching local row", async () => {
    (fetchShopifyOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shopifyOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const result = await backfillOrderChannels("org-1", "shop.myshopify.com", "token");

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, updated: 0 });
  });
});
