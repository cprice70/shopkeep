import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const mockFindMany = vi.fn();
const mockPullAndApply = vi.fn();

vi.mock("@/lib/db", () => ({ db: { query: { syncServiceConnections: { findMany: mockFindMany } } } }));
vi.mock("@/lib/sync-service-pull", () => ({ pullAndApply: (...args: unknown[]) => mockPullAndApply(...args) }));

const { GET } = await import("@/app/api/cron/sync-service-feed/route");

function request(authHeader?: string) {
  return new NextRequest("http://localhost/api/cron/sync-service-feed", {
    headers: authHeader ? { authorization: authHeader } : {},
  });
}

describe("GET /api/cron/sync-service-feed", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it("rejects a missing bearer token", async () => {
    const response = await GET(request());
    expect(response.status).toBe(401);
  });

  it("rejects a wrong bearer token", async () => {
    const response = await GET(request("Bearer wrong"));
    expect(response.status).toBe(401);
  });

  it("pulls every connection and reports pulled/failed counts", async () => {
    mockFindMany.mockResolvedValue([{ id: "c1" }, { id: "c2" }, { id: "c3" }]);
    mockPullAndApply
      .mockResolvedValueOnce({ pulled: 3, changed: 2, skipped: 1, failed: false })
      .mockResolvedValueOnce({ pulled: 0, changed: 0, skipped: 0, failed: true })
      .mockResolvedValueOnce({ pulled: 5, changed: 4, skipped: 1, failed: false });

    const response = await GET(request("Bearer test-cron-secret"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ pulled: 2, failed: 1, changed: 6, skipped: 2 });
    expect(mockPullAndApply).toHaveBeenCalledTimes(3);
  });

  it("skips connections that need reauthorization", async () => {
    mockFindMany.mockResolvedValue([]);

    await GET(request("Bearer test-cron-secret"));

    expect(mockFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.anything() }));
  });

  it("continues past a connection whose pull throws", async () => {
    mockFindMany.mockResolvedValue([{ id: "c1" }, { id: "c2" }]);
    mockPullAndApply.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ pulled: 1, changed: 1, skipped: 0, failed: false });

    const response = await GET(request("Bearer test-cron-secret"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ pulled: 1, failed: 1, changed: 1, skipped: 0 });
  });
});
