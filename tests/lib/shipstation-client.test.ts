import { describe, it, expect, vi, afterEach } from "vitest";
import {
  fetchShipStationOrdersSince,
  unregisterShipStationWebhook,
  verifyShipStationCredentials,
} from "@/lib/shipstation-client";

const apiKey = "test-key";
const apiSecret = "test-secret";

describe("fetchShipStationOrdersSince", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches orders and follows page-number pagination", async () => {
    const page1 = { orders: [{ orderId: 1, orderNumber: "1001" }], page: 1, pages: 2 };
    const page2 = { orders: [{ orderId: 2, orderNumber: "1002" }], page: 2, pages: 2 };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => page1 })
      .mockResolvedValueOnce({ ok: true, json: async () => page2 });

    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchShipStationOrdersSince(apiKey, apiSecret, "2026-07-02T00:00:00Z");

    expect(result).toHaveLength(2);
    expect(result[0].orderNumber).toBe("1001");
    expect(result[1].orderNumber).toBe("1002");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstCallUrl = fetchMock.mock.calls[0][0] as string;
    // ShipStation reads request dates as Pacific wall time.
    expect(firstCallUrl).toContain("modifyDateStart=2026-07-01%2017%3A00%3A00");
    const firstCallHeaders = fetchMock.mock.calls[0][1].headers;
    expect(firstCallHeaders.Authorization).toBe(
      `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`
    );
  });

  it("throws when the response is not ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 500 }));

    await expect(
      fetchShipStationOrdersSince(apiKey, apiSecret, "2026-07-02T00:00:00Z")
    ).rejects.toThrow("Failed to fetch orders: 500");
  });
});

describe("unregisterShipStationWebhook", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deletes only webhooks pointing at this app", async () => {
    const listResponse = {
      webhooks: [
        { WebhookID: 1, TargetURL: "https://app.example.com/api/webhooks/shipstation" },
        { WebhookID: 2, TargetURL: "https://someone-else.example.com/hook" },
      ],
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => listResponse })
      .mockResolvedValueOnce({ ok: true });

    vi.stubGlobal("fetch", fetchMock);

    await unregisterShipStationWebhook(apiKey, apiSecret);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("https://ssapi.shipstation.com/webhooks/1");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });
});

describe("verifyShipStationCredentials", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns true when the credentials check succeeds", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true }));
    expect(await verifyShipStationCredentials(apiKey, apiSecret)).toBe(true);
  });

  it("returns false when the credentials check fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 401 }));
    expect(await verifyShipStationCredentials(apiKey, apiSecret)).toBe(false);
  });
});
