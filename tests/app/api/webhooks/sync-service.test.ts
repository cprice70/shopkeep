import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createHmac } from "crypto";

const mockFindFirst = vi.fn();
const mockPullAndApply = vi.fn();
const afterCallbacks = vi.hoisted(() => [] as Array<() => unknown>);

// Keep the real NextRequest/NextResponse; capture `after` callbacks so a test
// can run them and await the deferred pull.
vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: (callback: () => unknown) => void afterCallbacks.push(callback) };
});

async function runAfterCallbacks() {
  await Promise.all(afterCallbacks.map((callback) => callback()));
}

vi.mock("@/lib/db", () => ({ db: { query: { syncServiceConnections: { findFirst: mockFindFirst } } } }));
vi.mock("@/lib/sync-service-pull", () => ({ pullAndApply: (...args: unknown[]) => mockPullAndApply(...args) }));
vi.mock("@/lib/credential-encryption", () => ({ decryptCredential: (value: string) => value.replace("enc:v1:", "") }));

const { POST } = await import("@/app/api/webhooks/sync-service/route");

const SECRET = "test-secret";

function sign(body: string, timestamp: number): string {
  return createHmac("sha256", SECRET).update(`${timestamp}.${body}`, "utf8").digest("base64");
}

function request(body: string, headers: Record<string, string>) {
  return new NextRequest("http://localhost/api/webhooks/sync-service", { method: "POST", body, headers });
}

describe("POST /api/webhooks/sync-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    afterCallbacks.length = 0;
    mockPullAndApply.mockResolvedValue({ pulled: 0, failed: false });
  });

  it("accepts a validly signed webhook and triggers a pull", async () => {
    mockFindFirst.mockResolvedValue({ id: "conn-1", organizationId: "org-1", signingSecret: `enc:v1:${SECRET}` });
    const body = JSON.stringify({ remote_tenant_id: "org-1" });
    const now = Date.now();

    const response = await POST(
      request(body, { "x-shop-service-signature": sign(body, now), "x-shop-service-timestamp": String(now) })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    await runAfterCallbacks();
    expect(mockPullAndApply).toHaveBeenCalledWith(expect.objectContaining({ id: "conn-1" }));
  });

  it("acks before the pull finishes", async () => {
    mockFindFirst.mockResolvedValue({ id: "conn-1", organizationId: "org-1", signingSecret: `enc:v1:${SECRET}` });
    mockPullAndApply.mockReturnValue(new Promise(() => {}));
    const body = JSON.stringify({ remote_tenant_id: "org-1" });
    const now = Date.now();

    const response = await POST(
      request(body, { "x-shop-service-signature": sign(body, now), "x-shop-service-timestamp": String(now) })
    );

    expect(response.status).toBe(200);
    expect(afterCallbacks).toHaveLength(1);
  });

  it("still acks with 200 and swallows the error when the pull rejects", async () => {
    mockFindFirst.mockResolvedValue({ id: "conn-1", organizationId: "org-1", signingSecret: `enc:v1:${SECRET}` });
    mockPullAndApply.mockRejectedValue(new Error("boom"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = JSON.stringify({ remote_tenant_id: "org-1" });
    const now = Date.now();

    const response = await POST(
      request(body, { "x-shop-service-signature": sign(body, now), "x-shop-service-timestamp": String(now) })
    );
    await expect(runAfterCallbacks()).resolves.toBeUndefined();

    expect(response.status).toBe(200);
    expect(consoleError).toHaveBeenCalledWith(
      "Sync service webhook pull failed",
      expect.objectContaining({ connectionId: "conn-1", error: "Error" })
    );
    consoleError.mockRestore();
  });

  it("rejects a wrong signature", async () => {
    mockFindFirst.mockResolvedValue({ id: "conn-1", organizationId: "org-1", signingSecret: `enc:v1:${SECRET}` });
    const body = JSON.stringify({ remote_tenant_id: "org-1" });

    const response = await POST(
      request(body, { "x-shop-service-signature": "wrong", "x-shop-service-timestamp": String(Date.now()) })
    );

    expect(response.status).toBe(401);
    await runAfterCallbacks();
    expect(mockPullAndApply).not.toHaveBeenCalled();
  });

  it("rejects a stale timestamp", async () => {
    mockFindFirst.mockResolvedValue({ id: "conn-1", organizationId: "org-1", signingSecret: `enc:v1:${SECRET}` });
    const body = JSON.stringify({ remote_tenant_id: "org-1" });
    const staleTimestamp = Date.now() - 10 * 60 * 1000;

    const response = await POST(
      request(body, { "x-shop-service-signature": sign(body, staleTimestamp), "x-shop-service-timestamp": String(staleTimestamp) })
    );

    expect(response.status).toBe(401);
    await runAfterCallbacks();
    expect(mockPullAndApply).not.toHaveBeenCalled();
  });

  it("rejects an unknown tenant", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const body = JSON.stringify({ remote_tenant_id: "unknown-org" });

    const response = await POST(
      request(body, { "x-shop-service-signature": "irrelevant", "x-shop-service-timestamp": String(Date.now()) })
    );

    expect(response.status).toBe(404);
    await runAfterCallbacks();
    expect(mockPullAndApply).not.toHaveBeenCalled();
  });

  it("rejects a body with no remote_tenant_id", async () => {
    const response = await POST(
      request("{}", { "x-shop-service-signature": "irrelevant", "x-shop-service-timestamp": String(Date.now()) })
    );

    expect(response.status).toBe(400);
  });
});
