import { describe, expect, it } from "vitest";
import { channelLabel, orderStatusDisplay } from "@/lib/display-labels";

const order = (fulfillmentStatus: string | null, financialStatus: string | null = "paid", cancelledAt: string | null = null) =>
  ({ fulfillmentStatus, financialStatus, cancelledAt });

describe("channelLabel", () => {
  it.each([
    ["amazon", "Amazon"], ["shopify", "Shopify"], ["walmart", "Walmart"], ["tiktok", "TikTok Shop"],
    ["etsy", "Etsy"], ["in_person", "In person"], ["shipstation", "ShipStation"],
    ["IN_PERSON", "In person"], ["ebay_motors", "Ebay motors"], [null, "Unknown"], ["", "Unknown"],
  ])("%s reads %s", (input, expected) => expect(channelLabel(input)).toBe(expected));
});

describe("orderStatusDisplay", () => {
  it.each([
    ["fulfilled"], ["Shipped"], ["DELIVERED"], ["completed"],
  ])("%s is Shipped", (s) => expect(orderStatusDisplay(order(s))).toEqual({ label: "Shipped", tone: "success" }));
  it.each([[null], [""], ["unfulfilled"], ["Pending"], ["awaiting_shipment"]])(
    "%s is Waiting to ship", (s) => expect(orderStatusDisplay(order(s))).toEqual({ label: "Waiting to ship", tone: "warning" }));
  it("partially_fulfilled is Partly shipped", () =>
    expect(orderStatusDisplay(order("Partially_Fulfilled"))).toEqual({ label: "Partly shipped", tone: "warning" }));
  it("cancelledAt wins over any status", () =>
    expect(orderStatusDisplay(order("fulfilled", "paid", "2026-11-01T00:00:00Z"))).toEqual({ label: "Cancelled", tone: "neutral" }));
  it.each([["cancelled"], ["Canceled"]])("%s is Cancelled", (s) =>
    expect(orderStatusDisplay(order(s)).label).toBe("Cancelled"));
  it("refunded reads Refunded", () =>
    expect(orderStatusDisplay(order(null, "Refunded"))).toEqual({ label: "Refunded", tone: "neutral" }));
  it("an unrecognised status reads as plain words, never snake_case", () =>
    expect(orderStatusDisplay(order("mystery_state"))).toEqual({ label: "Mystery state", tone: "neutral" }));
});

describe("orderStatusDisplay with marketplace wordings", () => {
  it.each([["Unshipped"], ["awaiting_payment"], ["on_hold"], ["On Hold"], ["pending_fulfillment"], ["Pending-Fulfillment"]])(
    "%s is Waiting to ship", (s) => expect(orderStatusDisplay(order(s))).toEqual({ label: "Waiting to ship", tone: "warning" }));
  it.each([["PartiallyShipped"], ["partially_shipped"], ["Partially Fulfilled"]])(
    "%s is Partly shipped", (s) => expect(orderStatusDisplay(order(s))).toEqual({ label: "Partly shipped", tone: "warning" }));
  it.each([["quarantined", "Quarantined"], ["Restocked", "Restocked"], ["InvoiceUnconfirmed", "Invoiceunconfirmed"], ["in-progress", "In progress"]])(
    "a status outside the map, %s, reads %s", (s, label) =>
      expect(orderStatusDisplay(order(s))).toEqual({ label, tone: "neutral" }));
});

describe("orderStatusDisplay for a source that no longer syncs", () => {
  it.each([[null], ["pending_fulfillment"], ["partially_fulfilled"]])(
    "%s is No longer synced, since its saved status can no longer change", (s) =>
      expect(orderStatusDisplay(order(s), false)).toEqual({ label: "No longer synced", tone: "neutral" }));
  it("keeps a final status, which stays true", () => {
    expect(orderStatusDisplay(order("Shipped"), false).label).toBe("Shipped");
    expect(orderStatusDisplay(order(null, "paid", "2026-11-01T00:00:00Z"), false).label).toBe("Cancelled");
    expect(orderStatusDisplay(order(null, "refunded"), false).label).toBe("Refunded");
  });
});
