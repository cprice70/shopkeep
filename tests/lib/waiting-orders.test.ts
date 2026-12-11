import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchConnectedSources, fetchWaitingScope, isOursToShip, isSyncedSource, type WaitingScope } from "@/lib/waiting-orders";

const order = (overrides: Record<string, unknown> = {}) => ({
  id: "o1",
  source: "sync_service",
  cancelledAt: null,
  fulfillmentStatus: null,
  financialStatus: "paid",
  ...overrides,
});

const scope: WaitingScope = { sources: new Set(["sync_service"]), marketplaceFulfilled: new Set(["fba-1"]) };

describe("isOursToShip", () => {
  it("counts a still-to-ship order when no scope is known yet", () => {
    expect(isOursToShip(order({ source: "shipstation" }), null)).toBe(true);
    expect(isOursToShip(order({ id: "fba-1" }), null)).toBe(true);
  });

  it("never counts an order that is already shipped, cancelled or refunded", () => {
    expect(isOursToShip(order({ fulfillmentStatus: "Shipped" }), scope)).toBe(false);
    expect(isOursToShip(order({ cancelledAt: "2026-11-30T00:00:00Z" }), scope)).toBe(false);
    expect(isOursToShip(order({ financialStatus: "refunded" }), null)).toBe(false);
  });

  it("counts an order from a connected source that the marketplace does not ship itself", () => {
    expect(isOursToShip(order(), scope)).toBe(true);
  });

  it("leaves out an order from a source that is not connected", () => {
    expect(isOursToShip(order({ source: "shipstation" }), scope)).toBe(false);
  });

  it("leaves out an order the marketplace fulfils", () => {
    expect(isOursToShip(order({ id: "fba-1" }), scope)).toBe(false);
  });
});

describe("fetchWaitingScope", () => {
  afterEach(() => vi.restoreAllMocks());

  function stub(statuses: Record<string, number>, needed: { status: number; body?: unknown }) {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/orders/needed")) {
        return new Response(JSON.stringify(needed.body ?? {}), { status: needed.status });
      }
      return new Response("{}", { status: statuses[url] ?? 404 });
    }) as unknown as typeof fetch;
    return global.fetch as unknown as ReturnType<typeof vi.fn>;
  }

  const connect = {
    shopify: "/api/integrations/shopify/connect",
    shipstation: "/api/integrations/shipstation/connect",
    sync: "/api/integrations/sync-service/connect",
  };

  it("reads the connected sources and the marketplace-fulfilled orders among them", async () => {
    const fetchMock = stub({ [connect.sync]: 200 }, { status: 200, body: { marketplaceFulfilled: ["fba-1"] } });

    const loaded = await fetchWaitingScope();

    expect([...loaded.sources]).toEqual(["sync_service"]);
    expect([...loaded.marketplaceFulfilled]).toEqual(["fba-1"]);
    expect(fetchMock).toHaveBeenCalledWith("/api/orders/needed?sources=sync_service");
  });

  it("treats a 404 from a connection check as not connected", async () => {
    stub({ [connect.shopify]: 200, [connect.sync]: 200 }, { status: 200, body: {} });

    const loaded = await fetchWaitingScope();

    expect([...loaded.sources].sort()).toEqual(["shopify", "sync_service"]);
  });

  it("rejects when a connection check fails with a server error", async () => {
    stub({ [connect.sync]: 500 }, { status: 200, body: {} });

    await expect(fetchWaitingScope()).rejects.toThrow();
  });

  it("rejects when the needed lookup fails", async () => {
    stub({ [connect.sync]: 200 }, { status: 500 });

    await expect(fetchWaitingScope()).rejects.toThrow();
  });
});

describe("isSyncedSource", () => {
  it("is true while the scope is not known, and for a connected source", () => {
    expect(isSyncedSource({ source: "shipstation" }, null)).toBe(true);
    expect(isSyncedSource({ source: "sync_service" }, { sources: new Set(["sync_service"]) })).toBe(true);
  });
  it("is false for a source that is no longer connected", () =>
    expect(isSyncedSource({ source: "shipstation" }, { sources: new Set(["sync_service"]) })).toBe(false));
});

describe("fetchConnectedSources", () => {
  afterEach(() => vi.restoreAllMocks());
  const stub = (statuses: Record<string, number>) => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => new Response("{}", { status: statuses[String(input)] ?? 404 })) as unknown as typeof fetch;
    return global.fetch as unknown as ReturnType<typeof vi.fn>;
  };

  it("names the connected sources without the needed lookup", async () => {
    const fetchMock = stub({ "/api/integrations/sync-service/connect": 200, "/api/integrations/shopify/connect": 200 });
    expect([...(await fetchConnectedSources())].sort()).toEqual(["shopify", "sync_service"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("rejects when a check fails for a reason other than not connected", async () => {
    stub({ "/api/integrations/shipstation/connect": 500 });
    await expect(fetchConnectedSources()).rejects.toThrow("Connection check failed for shipstation");
  });
});
