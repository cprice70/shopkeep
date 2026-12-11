import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockValuesReturning = vi.fn();
const mockValues = vi.fn(() => ({ returning: mockValuesReturning }));
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockSet = vi.fn(() => ({ where: mockUpdateWhere }));

vi.mock("@/lib/db", () => ({
  db: {
    query: { syncServiceConnections: { findFirst: mockFindFirst }, syncServiceListings: { findMany: mockFindMany } },
    insert: vi.fn(() => ({ values: mockValues })),
    update: vi.fn(() => ({ set: mockSet })),
    selectDistinct: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ channel: "etsy" }]) })) })),
  },
}));

vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ organizationId: "org-1", role: "owner" }),
  requireOwner: vi.fn().mockResolvedValue({ organizationId: "org-1", role: "owner" }),
}));

vi.mock("@/lib/credential-encryption", () => ({
  encryptCredential: (value: string) => `enc:v1:${value}`,
}));

const mockPull = vi.fn();
vi.mock("@/lib/sync-service-client", () => ({ createFeedClient: () => ({ pull: mockPull }) }));

const { GET, POST } = await import("@/app/api/integrations/sync-service/connect/route");

describe("GET /api/integrations/sync-service/connect", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 404 when there's no connection", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const response = await GET();

    expect(response.status).toBe(404);
  });

  it("returns connection status and channels when connected", async () => {
    mockFindFirst.mockResolvedValue({
      serviceUrl: "https://sync.example.com",
      subscriptionId: "sub-1",
      connectedAt: new Date("2026-09-20T00:00:00Z"),
      lastPulledAt: new Date("2026-09-22T11:59:00Z"),
      lastEventAt: new Date("2026-09-22T11:00:00Z"),
      reauthorizationRequiredAt: null,
    });

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.connected).toBe(true);
    expect(body.channels).toEqual(["etsy"]);
  });
});

describe("POST /api/integrations/sync-service/connect", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a request missing required fields", async () => {
    const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
      method: "POST",
      body: JSON.stringify({ serviceUrl: "https://sync.example.com" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
  });

  it("rejects a non-https serviceUrl before verifying", async () => {
    const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
      method: "POST",
      body: JSON.stringify({
        serviceUrl: "ftp://sync.example.com",
        subscriptionId: "sub-1",
        pullToken: "tok",
        signingSecret: "secret",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "serviceUrl must be an https URL" });
    expect(mockPull).not.toHaveBeenCalled();
  });

  it("rejects an unparseable serviceUrl", async () => {
    const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
      method: "POST",
      body: JSON.stringify({ serviceUrl: "not a url", subscriptionId: "sub-1", pullToken: "tok", signingSecret: "secret" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(mockPull).not.toHaveBeenCalled();
  });

  it("rejects an http serviceUrl in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
        method: "POST",
        body: JSON.stringify({
          serviceUrl: "http://sync.example.com",
          subscriptionId: "sub-1",
          pullToken: "tok",
          signingSecret: "secret",
        }),
      });

      const response = await POST(request);

      expect(response.status).toBe(400);
      expect(mockPull).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects when the feed reports a different tenant", async () => {
    mockPull.mockResolvedValue({ events: [], nextCursor: 0, remoteTenantId: "some-other-org" });

    const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
      method: "POST",
      body: JSON.stringify({
        serviceUrl: "https://sync.example.com",
        subscriptionId: "sub-1",
        pullToken: "tok",
        signingSecret: "secret",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
  });

  it("stores an encrypted connection on success", async () => {
    mockPull.mockResolvedValue({ events: [], nextCursor: 0, remoteTenantId: "org-1" });
    mockFindFirst.mockResolvedValue(undefined);
    mockValuesReturning.mockResolvedValue([{ id: "conn-1" }]);

    const request = new NextRequest("http://localhost/api/integrations/sync-service/connect", {
      method: "POST",
      body: JSON.stringify({
        serviceUrl: "https://sync.example.com",
        subscriptionId: "sub-1",
        pullToken: "tok",
        signingSecret: "secret",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ pullToken: "enc:v1:tok", signingSecret: "enc:v1:secret", cursor: 0 })
    );
  });
});
