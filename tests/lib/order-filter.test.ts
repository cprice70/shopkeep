import { describe, expect, it } from "vitest";
import { filterOrders } from "@/lib/order-filter";

const o = (
  orderNumber: string,
  channel: string,
  fulfillmentStatus: string | null = null,
  cancelledAt: string | null = null,
  shipBy: string | null = null
) => ({ id: orderNumber, source: "sync_service", orderNumber, channel, fulfillmentStatus, financialStatus: "paid", cancelledAt, shipBy });
const rows = [o("#1038", "shopify"), o("114-3941689", "amazon", "Shipped"), o("200012947", "walmart", null, "2026-11-01T00:00:00Z")];
const all = { query: "", status: "all", channel: "all", dueByTomorrow: false } as const;

describe("filterOrders", () => {
  it("returns everything with no filter", () => expect(filterOrders(rows, all)).toHaveLength(3));
  it.each([[" #1038 "], ["1038"], ["#10"]])("finds an order number by %s", (query) =>
    expect(filterOrders(rows, { ...all, query }).map((r) => r.orderNumber)).toEqual(["#1038"]));
  it("searches without regard to case", () =>
    expect(filterOrders([o("AMZ-Ab12", "amazon")], { ...all, query: "amz-aB" })).toHaveLength(1));
  it("filters by displayed status, whatever the stored case", () =>
    expect(filterOrders(rows, { ...all, status: "Shipped" }).map((r) => r.orderNumber)).toEqual(["114-3941689"]));
  it("treats a cancelled order as Cancelled, not Waiting", () => {
    expect(filterOrders(rows, { ...all, status: "Cancelled" })).toHaveLength(1);
    expect(filterOrders(rows, { ...all, status: "Waiting to ship" }).map((r) => r.orderNumber)).toEqual(["#1038"]);
  });
  it("combines channel with the other filters", () =>
    expect(filterOrders(rows, { ...all, query: "1", channel: "amazon" })).toHaveLength(1));
});

describe("filterOrders other statuses", () => {
  it("isolates orders whose status is outside the five known labels", () => {
    const list = [...rows, o("555", "walmart", "Acknowledged")];
    expect(filterOrders(list, { ...all, status: "Other" }).map((r) => r.orderNumber)).toEqual(["555"]);
  });
});

describe("filterOrders due by tomorrow", () => {
  const now = new Date(2026, 11, 1, 10, 0);
  const due = new Date(2026, 11, 2, 15, 0).toISOString();
  const later = new Date(2026, 11, 5, 15, 0).toISOString();

  it("keeps only orders still to ship whose deadline is by tomorrow", () => {
    const list = [
      o("1", "amazon", null, null, due),
      o("2", "amazon", null, null, later),
      o("3", "amazon"),
      o("4", "amazon", "Shipped", null, due),
      o("5", "amazon", null, "2026-11-30T00:00:00Z", due),
    ];
    expect(filterOrders(list, { ...all, dueByTomorrow: true }, null, now).map((r) => r.orderNumber)).toEqual(["1"]);
  });
  it("leaves out orders the waiting scope does not count, so it agrees with the dashboard", () => {
    const scope = { sources: new Set(["sync_service"]), marketplaceFulfilled: new Set(["2"]) };
    const list = [o("1", "amazon", null, null, due), o("2", "amazon", null, null, due), { ...o("3", "amazon", null, null, due), source: "shipstation" }];
    expect(filterOrders(list, { ...all, dueByTomorrow: true }, scope, now).map((r) => r.orderNumber)).toEqual(["1"]);
  });
  it("combines due-by-tomorrow with channel and search", () => {
    const list = [
      o("1001", "amazon", null, null, due),
      o("1002", "walmart", null, null, due),
      o("1003", "amazon", null, null, later),
      o("2001", "amazon", null, null, due),
    ];
    expect(
      filterOrders(list, { ...all, dueByTomorrow: true, channel: "amazon", query: "100" }, null, now).map((r) => r.orderNumber)
    ).toEqual(["1001"]);
  });
});

describe("filterOrders with a source that no longer syncs", () => {
  const scope = { sources: new Set(["sync_service"]), marketplaceFulfilled: new Set<string>() };
  const list = [o("1", "amazon"), { ...o("2", "amazon"), source: "shopify" }, { ...o("3", "walmart", "Shipped"), source: "shipstation" }];

  it("does not list its frozen orders as Waiting to ship", () =>
    expect(filterOrders(list, { ...all, status: "Waiting to ship" }, scope).map((r) => r.orderNumber)).toEqual(["1"]));
  it("finds them under Other, and keeps their final statuses", () => {
    expect(filterOrders(list, { ...all, status: "Other" }, scope).map((r) => r.orderNumber)).toEqual(["2"]);
    expect(filterOrders(list, { ...all, status: "Shipped" }, scope).map((r) => r.orderNumber)).toEqual(["3"]);
  });
  it("lists them as waiting while the scope is not known", () =>
    expect(filterOrders(list, { ...all, status: "Waiting to ship" }).map((r) => r.orderNumber)).toEqual(["1", "2"]));
});
