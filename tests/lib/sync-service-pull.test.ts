import { describe, it, expect, vi, beforeEach } from "vitest";
import { pullAndApply } from "@/lib/sync-service-pull";
import { db } from "@/lib/db";
import { FeedAuthError, FeedUnavailableError } from "@/lib/sync-service-client";

const mockPull = vi.fn();
const mockApplyFeedPage = vi.fn();
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockSet = vi.fn(() => ({ where: mockUpdateWhere }));

vi.mock("@/lib/sync-service-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sync-service-client")>("@/lib/sync-service-client");
  return { ...actual, createFeedClient: () => ({ pull: mockPull }) };
});

vi.mock("@/lib/sync-service-apply", () => ({ applyFeedPage: (...args: unknown[]) => mockApplyFeedPage(...args) }));

vi.mock("@/lib/db", () => ({ db: { update: vi.fn(() => ({ set: mockSet })) } }));

vi.mock("@/lib/credential-encryption", () => ({
  decryptCredential: (value: string) => value.replace("enc:v1:", ""),
}));

const connection = {
  id: "conn-1",
  organizationId: "org-1",
  serviceUrl: "https://sync.example.com",
  subscriptionId: "sub-1",
  pullToken: "enc:v1:tok",
  signingSecret: "enc:v1:secret",
  cursor: 0,
  feedEpoch: 0,
  lastPulledAt: null,
  lastEventAt: null,
  reauthorizationRequiredAt: null,
  connectedAt: new Date(),
};

describe("pullAndApply", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPull.mockReset();
    mockApplyFeedPage.mockResolvedValue({ changed: 0, skipped: 0, advanced: true });
  });

  it("stops after a short page and reports events pulled", async () => {
    mockPull.mockResolvedValueOnce({ events: [{ seq: 1 }], nextCursor: 1, remoteTenantId: "org-1" });

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 1, changed: 0, skipped: 0, failed: false });
    expect(mockPull).toHaveBeenCalledTimes(1);
  });

  it("stops on an empty page", async () => {
    mockPull.mockResolvedValueOnce({ events: [], nextCursor: 0, remoteTenantId: "org-1" });

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 0, changed: 0, skipped: 0, failed: false });
  });

  it("keeps paging while pages are full-sized, up to the page cap", async () => {
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ seq: i }));
    mockPull.mockResolvedValue({ events: fullPage, nextCursor: 200, remoteTenantId: "org-1" });

    const result = await pullAndApply(connection);

    expect(mockPull).toHaveBeenCalledTimes(25);
    expect(result.pulled).toBe(25 * 200);
  });

  it("stops and reports failed on a tenant mismatch, without applying the page", async () => {
    mockPull.mockResolvedValueOnce({ events: [{ seq: 1 }], nextCursor: 1, remoteTenantId: "some-other-org" });

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 0, changed: 0, skipped: 0, failed: true });
    expect(mockApplyFeedPage).not.toHaveBeenCalled();
  });

  it("sums changed and skipped across pages", async () => {
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ seq: i }));
    mockPull
      .mockResolvedValueOnce({ events: fullPage, nextCursor: 200, remoteTenantId: "org-1" })
      .mockResolvedValueOnce({ events: [{ seq: 201 }], nextCursor: 201, remoteTenantId: "org-1" });
    mockApplyFeedPage
      .mockResolvedValueOnce({ changed: 150, skipped: 50, advanced: true })
      .mockResolvedValueOnce({ changed: 0, skipped: 1, advanced: true });

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 201, changed: 150, skipped: 51, failed: false });
  });

  it("logs a summary with the skipped count even when every event was skipped", async () => {
    // A fully-skipped page must not look like a clean, empty replay.
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    mockPull.mockResolvedValueOnce({ events: [{ seq: 1 }], nextCursor: 1, remoteTenantId: "org-1" });
    mockApplyFeedPage.mockResolvedValueOnce({ changed: 0, skipped: 1, advanced: true });

    await pullAndApply(connection);

    expect(info).toHaveBeenCalledWith(
      "Sync service pull",
      expect.objectContaining({ connectionId: "conn-1", pulled: 1, changed: 0, skipped: 1, failed: false })
    );
    info.mockRestore();
  });

  it("keeps the counts from pages already applied when a later page fails", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ seq: i }));
    mockPull
      .mockResolvedValueOnce({ events: fullPage, nextCursor: 200, remoteTenantId: "org-1" })
      .mockRejectedValueOnce(new FeedUnavailableError("503"));
    mockApplyFeedPage.mockResolvedValueOnce({ changed: 198, skipped: 2, advanced: true });

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 200, changed: 198, skipped: 2, failed: true });
    expect(info).toHaveBeenCalledWith("Sync service pull", expect.objectContaining({ skipped: 2, failed: true }));
    info.mockRestore();
  });

  it("hands applyFeedPage the cursor and feed epoch each page was fetched from", async () => {
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ seq: i }));
    mockPull
      .mockResolvedValueOnce({ events: fullPage, nextCursor: 200, remoteTenantId: "org-1" })
      .mockResolvedValueOnce({ events: [{ seq: 201 }], nextCursor: 201, remoteTenantId: "org-1" });

    await pullAndApply({ ...connection, cursor: 0, feedEpoch: 3 });

    expect(mockApplyFeedPage.mock.calls.map((call) => call[0])).toEqual([
      { connectionId: "conn-1", cursor: 0, feedEpoch: 3 },
      { connectionId: "conn-1", cursor: 200, feedEpoch: 3 },
    ]);
  });

  it("stops paging, without failing, when a page's cursor write is rejected", async () => {
    const fullPage = Array.from({ length: 200 }, (_, i) => ({ seq: i }));
    mockPull.mockResolvedValue({ events: fullPage, nextCursor: 200, remoteTenantId: "org-1" });
    mockApplyFeedPage.mockResolvedValueOnce({ changed: 200, skipped: 0, advanced: false });

    const result = await pullAndApply(connection);

    expect(mockPull).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ pulled: 200, changed: 200, skipped: 0, failed: false });
  });

  it("sets reauthorization_required_at and reports failed on FeedAuthError", async () => {
    mockPull.mockRejectedValueOnce(new FeedAuthError("bad token"));

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 0, changed: 0, skipped: 0, failed: true });
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ reauthorizationRequiredAt: expect.any(Date) }));
  });

  it("leaves the cursor untouched and reports failed on FeedUnavailableError", async () => {
    mockPull.mockRejectedValueOnce(new FeedUnavailableError("503"));

    const result = await pullAndApply(connection);

    expect(result).toEqual({ pulled: 0, changed: 0, skipped: 0, failed: true });
    expect(db.update).not.toHaveBeenCalled();
  });
});
