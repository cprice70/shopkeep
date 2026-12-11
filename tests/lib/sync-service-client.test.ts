import { describe, it, expect, vi } from "vitest";
import { createFeedClient, FeedAuthError, FeedUnavailableError } from "@/lib/sync-service-client";

function fakeFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  return vi.fn().mockResolvedValue(response) as unknown as typeof fetch;
}

describe("createFeedClient", () => {
  it("pulls a page and parses the envelope", async () => {
    const fetchMock = fakeFetch({
      ok: true,
      status: 200,
      json: async () => ({
        events: [
          {
            seq: 1,
            type: "order.upserted",
            channel: "etsy",
            connectionId: "c1",
            externalAccountId: "a1",
            occurredAt: "2026-09-22T00:00:00Z",
            payload: {},
          },
        ],
        next_cursor: 1,
        remote_tenant_id: "org-1",
      }),
    });
    const client = createFeedClient({
      serviceUrl: "https://sync.example.com",
      pullToken: "tok",
      fetch: fetchMock,
    });

    const page = await client.pull(0, 200);

    expect(page.nextCursor).toBe(1);
    expect(page.remoteTenantId).toBe("org-1");
    expect(page.events).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith("https://sync.example.com/v1/feed?cursor=0&limit=200", {
      headers: { authorization: "Bearer tok", accept: "application/json" },
    });
  });

  it("throws FeedAuthError on a 401", async () => {
    const client = createFeedClient({
      serviceUrl: "https://sync.example.com",
      pullToken: "bad",
      fetch: fakeFetch({ ok: false, status: 401 }),
    });
    await expect(client.pull(0, 200)).rejects.toThrow(FeedAuthError);
  });

  it("throws FeedAuthError on a 403", async () => {
    const client = createFeedClient({
      serviceUrl: "https://sync.example.com",
      pullToken: "bad",
      fetch: fakeFetch({ ok: false, status: 403 }),
    });
    await expect(client.pull(0, 200)).rejects.toThrow(FeedAuthError);
  });

  it("throws FeedUnavailableError on a non-auth error status", async () => {
    const client = createFeedClient({
      serviceUrl: "https://sync.example.com",
      pullToken: "tok",
      fetch: fakeFetch({ ok: false, status: 500 }),
    });
    await expect(client.pull(0, 200)).rejects.toThrow(FeedUnavailableError);
  });

  it("throws FeedUnavailableError when fetch itself rejects", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED")) as unknown as typeof fetch;
    const client = createFeedClient({ serviceUrl: "https://sync.example.com", pullToken: "tok", fetch: fetchMock });
    await expect(client.pull(0, 200)).rejects.toThrow(FeedUnavailableError);
  });

  it("throws FeedUnavailableError on a malformed response body", async () => {
    const client = createFeedClient({
      serviceUrl: "https://sync.example.com",
      pullToken: "tok",
      fetch: fakeFetch({ ok: true, status: 200, json: async () => ({ events: "not an array" }) }),
    });
    await expect(client.pull(0, 200)).rejects.toThrow(FeedUnavailableError);
  });
});
