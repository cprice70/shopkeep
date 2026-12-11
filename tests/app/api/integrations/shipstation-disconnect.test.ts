import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: { query: { shipstationConnections: { findFirst: mockFindFirst } } },
}));

vi.mock("@/lib/auth", () => ({
  requireOwner: vi.fn().mockResolvedValue({ organizationId: "org-1", role: "owner" }),
}));

vi.mock("@/lib/credential-encryption", () => ({
  decryptCredential: (value: string) => value.replace("enc:v1:", ""),
}));

const mockUnregister = vi.fn();
vi.mock("@/lib/shipstation-client", () => ({ unregisterShipStationWebhook: mockUnregister }));

const mockRemove = vi.fn();
vi.mock("@/lib/order-ownership", () => ({ removeShipStationConnection: mockRemove }));

const { POST } = await import("@/app/api/integrations/shipstation/disconnect/route");

describe("POST /api/integrations/shipstation/disconnect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindFirst.mockResolvedValue({ id: "ss-1", apiKey: "enc:v1:key", apiSecret: "enc:v1:secret" });
    mockRemove.mockResolvedValue({ handedOff: ["amazon", "etsy"], replayQueued: true });
  });

  it("returns 404 when there's no connection", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const response = await POST();

    expect(response.status).toBe(404);
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it("hands ShipStation's channels to the sync service and reports them", async () => {
    mockUnregister.mockResolvedValue(undefined);

    const response = await POST();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockUnregister).toHaveBeenCalledWith("key", "secret");
    expect(mockRemove).toHaveBeenCalledWith("org-1");
    expect(body.handedOff).toEqual(["amazon", "etsy"]);
  });

  it("still disconnects when ShipStation rejects the credentials", async () => {
    mockUnregister.mockRejectedValue(new Error("Failed to list webhooks: 401"));

    const response = await POST();

    expect(response.status).toBe(200);
    expect(mockRemove).toHaveBeenCalledWith("org-1");
  });
});
