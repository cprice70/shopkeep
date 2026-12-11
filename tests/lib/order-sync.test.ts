import { describe, it, expect, vi, beforeEach } from "vitest";
import { upsertNormalizedOrder, type NormalizedOrder } from "@/lib/order-sync";
import { db } from "@/lib/db";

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

const normalizedOrder: NormalizedOrder = {
  organizationId: "org-1",
  source: "shopify",
  channel: "shopify",
  externalOrderId: "555",
  orderNumber: "1001",
  financialStatus: "paid",
  fulfillmentStatus: null,
  totalPrice: "39.98",
  currency: "USD",
  orderedAt: new Date("2026-07-10T12:00:00Z"),
  cancelledAt: null,
  lineItems: [{ sku: "WID-1", quantity: 2, price: "19.99", title: "Widget" }],
};

describe("upsertNormalizedOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a new order and matched line item when no order exists yet", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "product-1" });

    await upsertNormalizedOrder(normalizedOrder);

    expect(db.insert).toHaveBeenCalledTimes(2);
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

    await upsertNormalizedOrder(normalizedOrder);

    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1);
  });

  it("refreshes channel on update to the NormalizedOrder's current value, not the previously-stored one", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing-order-id",
      channel: "shopify",
    });
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "product-1" });

    const driftedOrder: NormalizedOrder = {
      ...normalizedOrder,
      channel: "amazon",
    };

    await upsertNormalizedOrder(driftedOrder);

    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ channel: "amazon" }));
  });

  it("records a line item with a null productId when the SKU has no local match", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    await upsertNormalizedOrder(normalizedOrder);

    expect(mockValues).toHaveBeenNthCalledWith(2, expect.objectContaining({ productId: null, sku: "WID-1" }));
  });

  it("sets cancelledAt when the order has been cancelled", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const cancelledOrder: NormalizedOrder = {
      ...normalizedOrder,
      cancelledAt: new Date("2026-07-11T00:00:00Z"),
    };

    await upsertNormalizedOrder(cancelledOrder);

    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ cancelledAt: new Date("2026-07-11T00:00:00Z") })
    );
  });

  it("stores who ships each line, and null when the source does not say", async () => {
    (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
    mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);
    await upsertNormalizedOrder({
      ...normalizedOrder,
      lineItems: [
        { sku: "WID-1", quantity: 1, price: "1.00", title: "Widget", fulfillment: "fba" },
        { sku: "WID-2", quantity: 1, price: "1.00", title: "Widget 2" },
      ],
    });

    expect(mockValues).toHaveBeenNthCalledWith(2, expect.objectContaining({ sku: "WID-1", fulfillment: "fba" }));
    expect(mockValues).toHaveBeenNthCalledWith(3, expect.objectContaining({ sku: "WID-2", fulfillment: null }));
  });

  describe("shipBy", () => {
    const deadline = new Date("2026-12-03T07:59:59.000Z");

    it("stores shipBy on insert", async () => {
      (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
      mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);

      await upsertNormalizedOrder({ ...normalizedOrder, shipBy: deadline });

      expect(mockValues).toHaveBeenNthCalledWith(1, expect.objectContaining({ shipBy: deadline }));
    });

    it("inserts a null shipBy when the writer says nothing about it", async () => {
      (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
      mockValuesReturning.mockResolvedValueOnce([{ id: "new-order-id" }]);

      await upsertNormalizedOrder(normalizedOrder);

      expect(mockValues).toHaveBeenNthCalledWith(1, expect.objectContaining({ shipBy: null }));
    });

    it("updates shipBy on a later event", async () => {
      (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-order-id" });

      await upsertNormalizedOrder({ ...normalizedOrder, shipBy: deadline });

      expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ shipBy: deadline }));
    });

    it("clears shipBy when a later event says null", async () => {
      (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-order-id" });

      await upsertNormalizedOrder({ ...normalizedOrder, shipBy: null });

      expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ shipBy: null }));
    });

    it("keeps the stored shipBy when a later event omits it", async () => {
      (db.query.orders.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "existing-order-id" });

      await upsertNormalizedOrder(normalizedOrder);

      expect((mockSet.mock.calls as unknown[][])[0][0]).not.toHaveProperty("shipBy");
    });
  });
});
