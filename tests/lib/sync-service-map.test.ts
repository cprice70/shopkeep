import { describe, it, expect } from "vitest";
import { isSupportedChannel, fitsNumeric10_2, mapWireOrder } from "@/lib/sync-service-map";
import type { WireOrder } from "@/lib/sync-service-types";

const baseWireOrder: WireOrder = {
  externalOrderId: "AMZ-1",
  orderNumber: "AMZ-1",
  financialStatus: null,
  fulfillmentStatus: "SHIPPED",
  totalPrice: "39.98",
  currency: "USD",
  orderedAt: "2026-09-22T00:00:00Z",
  updatedAt: "2026-09-22T00:05:00Z",
  cancelledAt: null,
  lines: [
    {
      lineId: "line-1",
      sku: "WID-1",
      externalId: "B000TEST",
      externalVariantId: "B000TEST",
      quantity: 2,
      price: "39.98",
      title: "Widget",
      action: "sale",
      fulfillment: "mfn",
    },
  ],
};

describe("isSupportedChannel", () => {
  it("accepts amazon and etsy", () => {
    expect(isSupportedChannel("amazon")).toBe(true);
    expect(isSupportedChannel("etsy")).toBe(true);
  });

  it("rejects null and unknown strings", () => {
    expect(isSupportedChannel(null)).toBe(false);
    expect(isSupportedChannel("in_person")).toBe(false);
  });

  it("accepts walmart, shopify and tiktok", () => {
    expect(isSupportedChannel("walmart")).toBe(true);
    expect(isSupportedChannel("shopify")).toBe(true);
    expect(isSupportedChannel("tiktok")).toBe(true);
  });
});

describe("fitsNumeric10_2", () => {
  it("accepts a plain decimal within range", () => {
    expect(fitsNumeric10_2("39.98")).toBe(true);
    expect(fitsNumeric10_2("0.00")).toBe(true);
    expect(fitsNumeric10_2("-15.50")).toBe(true);
  });

  it("accepts the largest representable value", () => {
    expect(fitsNumeric10_2("99999999.99")).toBe(true);
  });

  it("rejects a value with too many integer digits", () => {
    expect(fitsNumeric10_2("100000000.00")).toBe(false);
  });

  it("rejects a non-numeric string", () => {
    expect(fitsNumeric10_2("not-a-number")).toBe(false);
    expect(fitsNumeric10_2("")).toBe(false);
  });
});

describe("mapWireOrder", () => {
  it("maps a fully-priced order", () => {
    const result = mapWireOrder("org-1", "amazon", baseWireOrder);

    expect(result).not.toBeNull();
    expect(result?.organizationId).toBe("org-1");
    expect(result?.source).toBe("sync_service");
    expect(result?.channel).toBe("amazon");
    expect(result?.externalOrderId).toBe("AMZ-1");
    expect(result?.totalPrice).toBe("39.98");
    expect(result?.currency).toBe("USD");
    expect(result?.orderedAt).toEqual(new Date("2026-09-22T00:00:00Z"));
    expect(result?.cancelledAt).toBeNull();
    expect(result?.lineItems).toEqual([{ sku: "WID-1", quantity: 2, price: "39.98", title: "Widget", fulfillment: "mfn" }]);
  });

  it("maps cancelledAt when present", () => {
    const result = mapWireOrder("org-1", "amazon", {
      ...baseWireOrder,
      cancelledAt: "2026-09-22T01:00:00Z",
    });
    expect(result?.cancelledAt).toEqual(new Date("2026-09-22T01:00:00Z"));
  });

  describe("shipBy", () => {
    const map = (overrides: Record<string, unknown>) =>
      mapWireOrder("org-1", "amazon", { ...baseWireOrder, ...overrides } as WireOrder);

    it("maps shipBy to a Date", () =>
      expect(map({ shipBy: "2026-12-03T07:59:59.000Z" })?.shipBy).toEqual(new Date("2026-12-03T07:59:59.000Z")));

    it("maps a null or unreadable shipBy to null", () => {
      expect(map({ shipBy: null })?.shipBy).toBeNull();
      expect(map({ shipBy: "soon" })?.shipBy).toBeNull();
      expect(map({ shipBy: 1764748799000 })?.shipBy).toBeNull();
    });

    it.each(["0000-01-01T00:00:00Z", "-010000-01-01T00:00:00Z", "+010000-01-01T00:00:00Z", "12", "3"])(
      "maps the unreadable shipBy %s to null and still maps the order",
      (value) => {
        const mapped = map({ shipBy: value });
        expect(mapped).not.toBeNull();
        expect(mapped?.shipBy).toBeNull();
      }
    );

    it("leaves shipBy undefined when the event predates the field", () => {
      const mapped = map({});
      expect(mapped).not.toBeNull();
      expect(mapped?.shipBy).toBeUndefined();
    });
  });

  it("defaults a null line title to an empty string", () => {
    const result = mapWireOrder("org-1", "amazon", {
      ...baseWireOrder,
      lines: [{ ...baseWireOrder.lines[0], title: null }],
    });
    expect(result?.lineItems[0].title).toBe("");
  });

  it("returns null when totalPrice is null", () => {
    expect(mapWireOrder("org-1", "amazon", { ...baseWireOrder, totalPrice: null })).toBeNull();
  });

  it("returns null when currency is null", () => {
    expect(mapWireOrder("org-1", "amazon", { ...baseWireOrder, currency: null })).toBeNull();
  });

  it("returns null when totalPrice won't fit numeric(10,2)", () => {
    expect(mapWireOrder("org-1", "amazon", { ...baseWireOrder, totalPrice: "100000000.00" })).toBeNull();
  });

  it("returns null (rejecting the whole order) when any line price is null", () => {
    const result = mapWireOrder("org-1", "amazon", {
      ...baseWireOrder,
      lines: [
        baseWireOrder.lines[0],
        { ...baseWireOrder.lines[0], lineId: "line-2", price: null },
      ],
    });
    expect(result).toBeNull();
  });

  it("keeps a cancelled order whose line prices Amazon nulled, pricing those lines at zero", () => {
    // Amazon drops item prices once an order is cancelled; the cancel event
    // still carries the order total.
    const result = mapWireOrder("org-1", "amazon", {
      ...baseWireOrder,
      fulfillmentStatus: "CANCELLED",
      totalPrice: "27.61",
      cancelledAt: "2026-10-11T13:31:37.328Z",
      lines: [{ ...baseWireOrder.lines[0], price: null, action: "cancel" }],
    });

    expect(result?.fulfillmentStatus).toBe("CANCELLED");
    expect(result?.cancelledAt).toEqual(new Date("2026-10-11T13:31:37.328Z"));
    expect(result?.lineItems[0].price).toBe("0.00");
  });

  it("returns null when a line price won't fit numeric(10,2)", () => {
    const result = mapWireOrder("org-1", "amazon", {
      ...baseWireOrder,
      lines: [{ ...baseWireOrder.lines[0], price: "100000000.00" }],
    });
    expect(result).toBeNull();
  });
});

describe("mapWireOrder line fulfillment", () => {
  it("keeps who ships each line", () => {
    const fba = mapWireOrder("org-1", "amazon", { ...baseWireOrder, lines: [{ ...baseWireOrder.lines[0], fulfillment: "fba" }] });
    expect(fba?.lineItems[0].fulfillment).toBe("fba");
    expect(mapWireOrder("org-1", "amazon", baseWireOrder)?.lineItems[0].fulfillment).toBe("mfn");
  });
});
