import { describe, it, expect } from "vitest";
import { isAwaitingShipment } from "@/lib/order-status";

function order(fulfillmentStatus: string | null, overrides: Partial<Parameters<typeof isAwaitingShipment>[0]> = {}) {
  return { fulfillmentStatus, financialStatus: "paid", cancelledAt: null, ...overrides };
}

describe("isAwaitingShipment", () => {
  it.each([
    ["ShipStation/Shopify", "fulfilled"],
    ["Shopify via the feed", "FULFILLED"],
    ["Amazon", "Shipped"],
    ["Etsy", "Completed"],
    ["Walmart", "delivered"],
  ])("treats %s status %s as shipped", (_channel, status) => {
    expect(isAwaitingShipment(order(status))).toBe(false);
  });

  it.each([null, "unfulfilled", "UNFULFILLED", "Unshipped", "Paid", "PARTIALLY_FULFILLED", "PartiallyShipped"])(
    "treats %s as awaiting shipment",
    (status) => {
      expect(isAwaitingShipment(order(status))).toBe(true);
    }
  );

  it("treats a channel's cancelled status as not awaiting shipment", () => {
    expect(isAwaitingShipment(order("Canceled"))).toBe(false);
    expect(isAwaitingShipment(order("cancelled"))).toBe(false);
  });

  it("excludes cancelled and refunded orders", () => {
    expect(isAwaitingShipment(order(null, { cancelledAt: "2026-10-01T00:00:00Z" }))).toBe(false);
    expect(isAwaitingShipment(order(null, { financialStatus: "refunded" }))).toBe(false);
  });
});
