import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { UnauthorizedError } from "@/lib/auth/guard-errors";

const mockFindMany = vi.fn();
const mockListingsWhere = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    query: { orders: { findMany: mockFindMany } },
    select: () => ({ from: () => ({ where: mockListingsWhere }) }),
  },
}));

const mockRequireAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ requireAuth: mockRequireAuth }));

const { GET } = await import("@/app/api/orders/needed/route");

function pendingOrder(overrides: Record<string, unknown>) {
  return {
    id: "o1",
    source: "sync_service",
    fulfillmentStatus: "Unshipped",
    financialStatus: "paid",
    cancelledAt: null,
    lineItems: [],
    ...overrides,
  };
}

function lineItem(sku: string, quantity: number, productName: string | null = null, fulfillment: string | null = null) {
  return { sku, quantity, title: "", fulfillment, product: productName ? { name: productName } : null };
}

function get(query: string) {
  return GET(new NextRequest(`http://localhost/api/orders/needed${query}`));
}

describe("GET /api/orders/needed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ organizationId: "org-1" });
    mockListingsWhere.mockResolvedValue([]);
  });

  it("totals the lines of orders still waiting to ship", async () => {
    mockFindMany.mockResolvedValue([
      pendingOrder({ lineItems: [lineItem("PUG-1", 2, "Pug Eyeglass Holder")] }),
      pendingOrder({ lineItems: [lineItem("PUG-1", 3, "Pug Eyeglass Holder")] }),
      pendingOrder({ fulfillmentStatus: "Shipped", lineItems: [lineItem("PUG-1", 10)] }),
      pendingOrder({ financialStatus: "refunded", lineItems: [lineItem("PUG-1", 10)] }),
    ]);

    const response = await get("?sources=sync_service");

    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([
      { sku: "PUG-1", name: "Pug Eyeglass Holder", quantity: 5, left: null, have: null, short: 0 },
    ]);
  });

  it("leaves out orders whose source isn't connected", async () => {
    mockFindMany.mockResolvedValue([
      pendingOrder({ source: "shipstation", lineItems: [lineItem("PUG-1", 4)] }),
      pendingOrder({ lineItems: [lineItem("BEAGLE-1", 1)] }),
    ]);

    const response = await get("?sources=sync_service");

    expect((await response.json()).items.map((item: { sku: string }) => item.sku)).toEqual(["BEAGLE-1"]);
  });

  it("names variants by their Shopify listing", async () => {
    mockFindMany.mockResolvedValue([
      pendingOrder({ lineItems: [lineItem("CEDAR-RW", 1, "Cedar Eyeglass Holder")] }),
    ]);
    mockListingsWhere.mockResolvedValue([{ sku: "CEDAR-RW", title: "Cedar Eyeglass Holder — Red & White" }]);

    const response = await get("?sources=sync_service");

    expect((await response.json()).items[0].name).toBe("Cedar Eyeglass Holder — Red & White");
  });

  it("returns an empty list without reading listings when nothing is pending", async () => {
    mockFindMany.mockResolvedValue([]);

    const response = await get("?sources=sync_service");

    expect(await response.json()).toEqual({ items: [], orders: [], marketplaceFulfilled: [], stockSyncedAt: null });
    expect(mockListingsWhere).not.toHaveBeenCalled();
  });

  it("returns 401 when signed out", async () => {
    mockRequireAuth.mockRejectedValue(new UnauthorizedError());

    const response = await get("?sources=sync_service");

    expect(response.status).toBe(401);
  });

  it("returns 500, not 401, for an unrelated error that mentions Unauthorized", async () => {
    mockRequireAuth.mockRejectedValue(new Error("Upstream said: Unauthorized"));

    const response = await get("?sources=sync_service");

    expect(response.status).toBe(500);
  });

  it("adds have and short from the Shopify listing quantity", async () => {
    mockFindMany.mockResolvedValue([pendingOrder({ id: "o1", lineItems: [lineItem("CDR-TRI-01", 4)] })]);
    mockListingsWhere.mockResolvedValue([
      { sku: "CDR-TRI-01", title: "Cedar keychain, Tri-Color", quantity: -3, lastSeenAt: new Date("2026-11-20T14:14:00Z") },
    ]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body.items[0]).toMatchObject({ sku: "CDR-TRI-01", quantity: 4, have: 1, short: 3 });
    expect(body.orders).toEqual([{ id: "o1", itemCount: 4, blocked: true }]);
    expect(body.stockSyncedAt).toBe("2026-11-20T14:14:00.000Z");
  });

  it("adds up two listings for one SKU and ignores a null quantity", async () => {
    mockFindMany.mockResolvedValue([pendingOrder({ lineItems: [lineItem("A", 1)] })]);
    mockListingsWhere.mockResolvedValue([
      { sku: "A", title: "A", quantity: 2, lastSeenAt: new Date("2026-11-20T10:00:00Z") },
      { sku: "A", title: "A", quantity: 3, lastSeenAt: new Date("2026-11-20T11:00:00Z") },
      { sku: "A", title: "A", quantity: null, lastSeenAt: new Date("2026-11-20T12:00:00Z") },
    ]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body.items[0]).toMatchObject({ left: 5, have: 6, short: 0 });
    expect(body.stockSyncedAt).toBe("2026-11-20T11:00:00.000Z");
  });

  it("leaves stock unknown when no listing reports a quantity", async () => {
    mockFindMany.mockResolvedValue([pendingOrder({ lineItems: [lineItem("FBA-1", 2)] })]);
    mockListingsWhere.mockResolvedValue([{ sku: "FBA-1", title: "FBA item", quantity: null, lastSeenAt: new Date() }]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body.items[0]).toMatchObject({ have: null, short: 0 });
    expect(body.orders[0].blocked).toBe(false);
    expect(body.stockSyncedAt).toBeNull();
  });

  it("reports each waiting order separately and leaves shipped ones out", async () => {
    mockFindMany.mockResolvedValue([
      pendingOrder({ id: "o1", lineItems: [lineItem("A", 2), lineItem("B", 1)] }),
      pendingOrder({ id: "o2", lineItems: [lineItem("B", 1)] }),
      pendingOrder({ id: "o3", fulfillmentStatus: "Shipped", lineItems: [lineItem("A", 9)] }),
    ]);
    mockListingsWhere.mockResolvedValue([{ sku: "A", title: "A", quantity: -1, lastSeenAt: new Date() }]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body.orders).toEqual([
      { id: "o1", itemCount: 3, blocked: true },
      { id: "o2", itemCount: 1, blocked: false },
    ]);
  });

  it("returns the empty shape when no source is connected", async () => {
    const body = await (await get("")).json();

    expect(body).toEqual({ items: [], orders: [], marketplaceFulfilled: [], stockSyncedAt: null });
  });

  it("does not look up listings for a blank SKU", async () => {
    mockFindMany.mockResolvedValue([pendingOrder({ lineItems: [lineItem("", 1), lineItem("A", 1)] })]);
    mockListingsWhere.mockResolvedValue([
      { sku: "", title: "Some blank-SKU variant", quantity: 9, lastSeenAt: new Date("2026-11-20T12:00:00Z") },
      { sku: "A", title: "A", quantity: 1, lastSeenAt: new Date("2026-11-19T12:00:00Z") },
    ]);

    const body = await (await get("?sources=sync_service")).json();

    const blank = body.items.find((item: { sku: string }) => item.sku === "");
    expect(blank.name).not.toBe("Some blank-SKU variant");
    expect(blank.have).toBeNull();
    expect(body.stockSyncedAt).toBe("2026-11-19T12:00:00.000Z");
  });

  it("leaves lines the marketplace ships itself out of the pick list", async () => {
    mockFindMany.mockResolvedValue([
      pendingOrder({ id: "mfn", lineItems: [lineItem("A", 2, null, "mfn")] }),
      pendingOrder({ id: "fba", lineItems: [lineItem("A", 5, null, "fba")] }),
      pendingOrder({ id: "old", lineItems: [lineItem("A", 1, null, null)] }),
    ]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ sku: "A", quantity: 3 });
    expect(body.orders.map((order: { id: string }) => order.id)).toEqual(["mfn", "old"]);
    expect(body.marketplaceFulfilled).toEqual(["fba"]);
  });

  it("still reports marketplace-fulfilled orders when nothing else is waiting", async () => {
    mockFindMany.mockResolvedValue([pendingOrder({ id: "fba", lineItems: [lineItem("A", 5, null, "fba")] })]);

    const body = await (await get("?sources=sync_service")).json();

    expect(body).toEqual({ items: [], orders: [], marketplaceFulfilled: ["fba"], stockSyncedAt: null });
  });
});
