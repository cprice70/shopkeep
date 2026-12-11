import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  resolveShipStationOrderChannel,
  syncShipStationOrder,
  backfillFulfillmentStatus,
  repairOrderTimestamps,
} from "@/lib/shipstation-orders-sync";
import { upsertNormalizedOrder } from "@/lib/order-sync";
import { db } from "@/lib/db";
import { fetchShipStationOrdersSince } from "@/lib/shipstation-client";
import type { ShipStationOrder } from "@/lib/shipstation-client";

vi.mock("@/lib/order-sync", () => ({
  upsertNormalizedOrder: vi.fn(),
}));

const ownerOf = vi.fn(() => "shipstation");
vi.mock("@/lib/order-ownership", () => ({
  loadOrderOwnership: vi.fn(async () => ownerOf),
}));

const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockSet = vi.fn(() => ({ where: mockUpdateWhere }));

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      orders: { findFirst: vi.fn() },
    },
    update: vi.fn(() => ({ set: mockSet })),
  },
}));

vi.mock("@/lib/shipstation-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shipstation-client")>();
  return { ...actual, fetchShipStationOrdersSince: vi.fn() };
});

const shipStationOrder: ShipStationOrder = {
  orderId: 555,
  orderNumber: "1001",
  orderStatus: "awaiting_shipment",
  orderDate: "2026-07-10T05:00:00.0000000",
  modifyDate: "2026-07-10T05:00:00.0000000",
  orderTotal: 39.98,
  items: [{ sku: "WID-1", name: "Widget", quantity: 2, unitPrice: 19.99 }],
  advancedOptions: { storeId: 1, source: null },
};

describe("resolveShipStationOrderChannel", () => {
  it("matches a marketplace keyword in advancedOptions.source", () => {
    expect(
      resolveShipStationOrderChannel({ ...shipStationOrder, advancedOptions: { source: "amazon" } })
    ).toBe("amazon");
  });

  it("is case-insensitive", () => {
    expect(
      resolveShipStationOrderChannel({ ...shipStationOrder, advancedOptions: { source: "Etsy" } })
    ).toBe("etsy");
  });

  it("falls back to shipstation and logs when the source doesn't match a known marketplace", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      resolveShipStationOrderChannel({ ...shipStationOrder, advancedOptions: { source: null } })
    ).toBe("shipstation");
    expect(errorSpy).toHaveBeenCalledWith(
      "Could not determine marketplace channel for order, defaulting to shipstation",
      expect.objectContaining({ externalOrderId: "555" })
    );

    errorSpy.mockRestore();
  });

  it("falls back to shipstation when advancedOptions is missing entirely", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { advancedOptions, ...rest } = shipStationOrder;
    expect(resolveShipStationOrderChannel(rest as ShipStationOrder)).toBe("shipstation");
    errorSpy.mockRestore();
  });
});

describe("syncShipStationOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps a ShipStation order onto NormalizedOrder and upserts it", async () => {
    await syncShipStationOrder("org-1", shipStationOrder);

    expect(upsertNormalizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-1",
        source: "shipstation",
        channel: "shipstation",
        externalOrderId: "555",
        orderNumber: "1001",
        fulfillmentStatus: "awaiting_shipment",
        totalPrice: "39.98",
        currency: "USD",
        cancelledAt: null,
        lineItems: [{ sku: "WID-1", quantity: 2, price: "19.99", title: "Widget" }],
      })
    );
  });

  it("maps orderStatus \"shipped\" to fulfillmentStatus \"fulfilled\", matching Shopify's vocabulary that shared status-display code checks for", async () => {
    const shippedOrder: ShipStationOrder = { ...shipStationOrder, orderStatus: "shipped" };

    await syncShipStationOrder("org-1", shippedOrder);

    expect(upsertNormalizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ fulfillmentStatus: "fulfilled" })
    );
  });

  it("skips an order whose channel another source owns", async () => {
    ownerOf.mockReturnValueOnce("sync_service");

    await syncShipStationOrder("org-1", { ...shipStationOrder, advancedOptions: { source: "etsy" } });

    expect(ownerOf).toHaveBeenCalledWith("etsy");
    expect(upsertNormalizedOrder).not.toHaveBeenCalled();
  });

  it("reads orderDate as US Pacific time, not UTC", async () => {
    // Walmart PO 129126395193699: Walmart reports 2026-09-19T23:27:26.598Z.
    await syncShipStationOrder("org-1", { ...shipStationOrder, orderDate: "2026-09-19T16:27:26.5970000" });

    expect(upsertNormalizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderedAt: new Date("2026-09-19T23:27:26.597Z") })
    );
  });

  it("sets cancelledAt to modifyDate, read as US Pacific time, when orderStatus is cancelled", async () => {
    const cancelledOrder: ShipStationOrder = {
      ...shipStationOrder,
      orderStatus: "cancelled",
      modifyDate: "2026-07-10T17:00:00.0000000",
    };

    await syncShipStationOrder("org-1", cancelledOrder);

    expect(upsertNormalizedOrder).toHaveBeenCalledWith(
      expect.objectContaining({ cancelledAt: new Date("2026-07-11T00:00:00Z") })
    );
  });
});

describe("backfillFulfillmentStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("corrects an existing row's fulfillmentStatus from a stale raw \"shipped\" value to \"fulfilled\"", async () => {
    const shippedOrder: ShipStationOrder = { ...shipStationOrder, orderStatus: "shipped" };
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shippedOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing-order-id",
      fulfillmentStatus: "shipped",
    });

    const result = await backfillFulfillmentStatus("org-1", "key", "secret");

    expect(db.update).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith({ fulfillmentStatus: "fulfilled" });
    expect(result).toEqual({ checked: 1, updated: 1 });
  });

  it("skips rows whose fulfillmentStatus is already correct", async () => {
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shipStationOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing-order-id",
      fulfillmentStatus: "awaiting_shipment",
    });

    const result = await backfillFulfillmentStatus("org-1", "key", "secret");

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, updated: 0 });
  });

  it("skips orders with no matching local row", async () => {
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shipStationOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const result = await backfillFulfillmentStatus("org-1", "key", "secret");

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, updated: 0 });
  });
});

describe("repairOrderTimestamps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Stored before the Pacific-time fix: orderDate read as if it were UTC.
  const skewedRow = {
    id: "existing-order-id",
    orderNumber: "1001",
    orderedAt: new Date("2026-07-10T05:00:00Z"),
    cancelledAt: null,
  };

  it("reports the corrected timestamps without writing on a dry run", async () => {
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shipStationOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(skewedRow);

    const result = await repairOrderTimestamps("org-1", "key", "secret", { confirm: false });

    expect(fetchShipStationOrdersSince).toHaveBeenCalledWith("key", "secret", "2026-07-02T00:00:00Z");
    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({
      checked: 1,
      applied: false,
      changes: [
        {
          orderNumber: "1001",
          externalOrderId: "555",
          orderedAtBefore: new Date("2026-07-10T05:00:00Z"),
          orderedAtAfter: new Date("2026-07-10T12:00:00Z"),
          cancelledAtBefore: null,
          cancelledAtAfter: null,
        },
      ],
    });
  });

  it("rewrites orderedAt and cancelledAt when confirmed", async () => {
    const cancelledOrder: ShipStationOrder = {
      ...shipStationOrder,
      orderStatus: "cancelled",
      modifyDate: "2026-07-10T17:00:00.0000000",
    };
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([cancelledOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...skewedRow,
      cancelledAt: new Date("2026-07-10T17:00:00Z"),
    });

    const result = await repairOrderTimestamps("org-1", "key", "secret", { confirm: true });

    expect(mockSet).toHaveBeenCalledWith({
      orderedAt: new Date("2026-07-10T12:00:00Z"),
      cancelledAt: new Date("2026-07-11T00:00:00Z"),
    });
    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
    expect(result.applied).toBe(true);
    expect(result.changes).toHaveLength(1);
  });

  it("leaves rows that already hold the corrected timestamps alone, so a re-run is a no-op", async () => {
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shipStationOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...skewedRow,
      orderedAt: new Date("2026-07-10T12:00:00Z"),
    });

    const result = await repairOrderTimestamps("org-1", "key", "secret", { confirm: true });

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, applied: true, changes: [] });
  });

  it("skips orders with no matching ShipStation row", async () => {
    (fetchShipStationOrdersSince as ReturnType<typeof vi.fn>).mockResolvedValueOnce([shipStationOrder]);
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const result = await repairOrderTimestamps("org-1", "key", "secret", { confirm: true });

    expect(db.update).not.toHaveBeenCalled();
    expect(result.changes).toEqual([]);
  });
});
