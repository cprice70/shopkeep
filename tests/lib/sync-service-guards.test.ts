import { describe, it, expect } from "vitest";
import { isWireOrder, isWireListing, isWireListingRemoved } from "@/lib/sync-service-guards";

const validOrder = {
  externalOrderId: "AMZ-1",
  orderNumber: "AMZ-1",
  financialStatus: null,
  fulfillmentStatus: "SHIPPED",
  totalPrice: "39.98",
  currency: "USD",
  orderedAt: "2026-09-22T00:00:00Z",
  updatedAt: "2026-09-22T00:05:00Z",
  cancelledAt: null,
  lines: [{ lineId: "l1", sku: "WID-1", quantity: 2, price: "39.98", title: "Widget", action: "sale", fulfillment: "mfn" }],
};

const validListing = {
  externalSku: "WID-1",
  externalVariantId: "v1",
  externalId: "ext-1",
  title: "Widget",
  barcode: null,
  status: "active",
  quantity: 5,
  fulfillmentType: null,
  updatedAt: "2026-09-22T00:00:00Z",
};

describe("isWireOrder", () => {
  it("accepts a well-formed order", () => {
    expect(isWireOrder(validOrder)).toBe(true);
  });

  it("accepts an order whatever its shipBy is: absent, null, a date, or garbage", () => {
    expect(isWireOrder(validOrder)).toBe(true);
    expect(isWireOrder({ ...validOrder, shipBy: null })).toBe(true);
    expect(isWireOrder({ ...validOrder, shipBy: "2026-12-03T07:59:59.000Z" })).toBe(true);
    expect(isWireOrder({ ...validOrder, shipBy: "soon" })).toBe(true);
    expect(isWireOrder({ ...validOrder, shipBy: 1764748799000 })).toBe(true);
  });

  it("accepts an order with null money (mapWireOrder decides what to do with it)", () => {
    expect(isWireOrder({ ...validOrder, totalPrice: null, currency: null })).toBe(true);
  });

  it("accepts a cancelled order and an order with no lines", () => {
    expect(isWireOrder({ ...validOrder, cancelledAt: "2026-09-22T01:00:00Z", lines: [] })).toBe(true);
  });

  it("rejects non-objects", () => {
    expect(isWireOrder(null)).toBe(false);
    expect(isWireOrder("order")).toBe(false);
    expect(isWireOrder([])).toBe(false);
  });

  it("rejects a missing or null lines array", () => {
    const { lines: _lines, ...withoutLines } = validOrder;
    expect(isWireOrder(withoutLines)).toBe(false);
    expect(isWireOrder({ ...validOrder, lines: null })).toBe(false);
  });

  it("rejects an unparseable orderedAt or cancelledAt", () => {
    expect(isWireOrder({ ...validOrder, orderedAt: "not a date" })).toBe(false);
    expect(isWireOrder({ ...validOrder, cancelledAt: "not a date" })).toBe(false);
  });

  it("rejects an empty externalOrderId", () => {
    expect(isWireOrder({ ...validOrder, externalOrderId: "" })).toBe(false);
  });

  it("rejects a numeric price (money must stay a decimal string)", () => {
    expect(isWireOrder({ ...validOrder, totalPrice: 39.98 })).toBe(false);
    expect(isWireOrder({ ...validOrder, lines: [{ ...validOrder.lines[0], price: 39.98 }] })).toBe(false);
  });

  it("rejects a line quantity that isn't an integer that fits a Postgres integer", () => {
    expect(isWireOrder({ ...validOrder, lines: [{ ...validOrder.lines[0], quantity: 1.5 }] })).toBe(false);
    expect(isWireOrder({ ...validOrder, lines: [{ ...validOrder.lines[0], quantity: 2147483648 }] })).toBe(false);
  });
});

describe("isWireListing", () => {
  it("accepts a well-formed listing, including a null quantity (Amazon FBA)", () => {
    expect(isWireListing(validListing)).toBe(true);
    expect(isWireListing({ ...validListing, quantity: null })).toBe(true);
  });

  it("accepts an empty externalSku (Etsy allows a listing with no SKU)", () => {
    expect(isWireListing({ ...validListing, externalSku: "" })).toBe(true);
  });

  it("rejects a missing externalSku or externalVariantId", () => {
    const { externalSku: _sku, ...withoutSku } = validListing;
    expect(isWireListing(withoutSku)).toBe(false);
    expect(isWireListing({ ...validListing, externalVariantId: null })).toBe(false);
  });

  it("rejects a quantity that isn't an integer that fits a Postgres integer", () => {
    expect(isWireListing({ ...validListing, quantity: 2.5 })).toBe(false);
    expect(isWireListing({ ...validListing, quantity: 3_000_000_000 })).toBe(false);
    expect(isWireListing({ ...validListing, quantity: "5" })).toBe(false);
  });
});

describe("isWireListingRemoved", () => {
  it("accepts a well-formed removal", () => {
    expect(isWireListingRemoved({ externalSku: "WID-1", externalVariantId: "v1", removedAt: "2026-09-22T00:00:00Z" })).toBe(true);
  });

  it("rejects a missing key or an unparseable removedAt", () => {
    expect(isWireListingRemoved({ externalVariantId: "v1", removedAt: "2026-09-22T00:00:00Z" })).toBe(false);
    expect(isWireListingRemoved({ externalSku: "WID-1", externalVariantId: "v1", removedAt: "nope" })).toBe(false);
  });
});
