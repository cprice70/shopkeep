import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { decryptCredential, encryptCredential } from "@/lib/credential-encryption";
import {
  migrateToExpiringOfflineToken,
  refreshShopifyAccessToken,
  ShopifyTokenRejectedError,
  ShopifyUnauthorizedError,
} from "@/lib/shopify-client";
import {
  getShopifyAccessToken,
  ShopifyReauthorizationRequiredError,
  withShopifyAccessToken,
} from "@/lib/shopify-access-token";

const mockFindFirst = vi.fn();
const mockLockedRows = vi.fn();
const mockTxExecute = vi.fn().mockResolvedValue(undefined);
const mockTxUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockTxSet = vi.fn(() => ({ where: mockTxUpdateWhere }));
const tx = {
  select: vi.fn(() => ({ from: () => ({ where: () => ({ for: mockLockedRows }) }) })),
  update: vi.fn(() => ({ set: mockTxSet })),
  execute: mockTxExecute,
};

vi.mock("@/lib/db", () => ({
  db: {
    query: { shopifyConnections: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    transaction: vi.fn((callback: (transaction: unknown) => unknown) => callback(tx)),
  },
}));

vi.mock("@/lib/shopify-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shopify-client")>();
  return { ...actual, refreshShopifyAccessToken: vi.fn(), migrateToExpiringOfflineToken: vi.fn() };
});

const now = new Date("2026-09-13T12:00:00Z");
const minutesFromNow = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const newTokenSet = {
  accessToken: "shpat_new",
  accessTokenExpiresAt: minutesFromNow(60),
  refreshToken: "shprt_new",
  refreshTokenExpiresAt: minutesFromNow(90 * 24 * 60),
};

function connection(overrides: Record<string, unknown> = {}) {
  return {
    id: "conn-1",
    shopDomain: "test-shop.myshopify.com",
    accessToken: encryptCredential("shpat_current"),
    accessTokenExpiresAt: minutesFromNow(30),
    refreshToken: encryptCredential("shprt_current"),
    refreshTokenExpiresAt: minutesFromNow(60 * 24 * 60),
    reauthorizationRequiredAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));
  vi.stubEnv("SHOPIFY_CLIENT_ID", "client-id");
  vi.stubEnv("SHOPIFY_CLIENT_SECRET", "client-secret");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("getShopifyAccessToken", () => {
  it("returns a fresh token without locking or calling Shopify", async () => {
    mockFindFirst.mockResolvedValueOnce(connection());

    await expect(getShopifyAccessToken("conn-1")).resolves.toBe("shpat_current");
    expect(db.transaction).not.toHaveBeenCalled();
    expect(refreshShopifyAccessToken).not.toHaveBeenCalled();
  });

  it("refreshes a token within 5 minutes of expiry and stores the new set encrypted", async () => {
    const expiring = connection({ accessTokenExpiresAt: minutesFromNow(4) });
    mockFindFirst.mockResolvedValueOnce(expiring);
    mockLockedRows.mockResolvedValueOnce([expiring]);
    vi.mocked(refreshShopifyAccessToken).mockResolvedValueOnce(newTokenSet);

    await expect(getShopifyAccessToken("conn-1")).resolves.toBe("shpat_new");

    expect(refreshShopifyAccessToken).toHaveBeenCalledWith(
      "test-shop.myshopify.com",
      "client-id",
      "client-secret",
      "shprt_current"
    );
    const [written] = mockTxSet.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(decryptCredential(written.accessToken as string)).toBe("shpat_new");
    expect(decryptCredential(written.refreshToken as string)).toBe("shprt_new");
    expect(written).toMatchObject({
      accessTokenExpiresAt: newTokenSet.accessTokenExpiresAt,
      refreshTokenExpiresAt: newTokenSet.refreshTokenExpiresAt,
      reauthorizationRequiredAt: null,
    });

    // The lock timeout is set before the row lock is taken, so a worker
    // stuck behind another one's refresh fails fast instead of queuing.
    expect(mockTxExecute).toHaveBeenCalledTimes(1);
    const [statement] = mockTxExecute.mock.calls[0];
    expect(new PgDialect().sqlToQuery(statement).sql).toBe("SET LOCAL lock_timeout = '30s'");
    expect(mockTxExecute.mock.invocationCallOrder[0]).toBeLessThan(tx.select.mock.invocationCallOrder[0]);

    // Must be an exclusive lock (FOR UPDATE), not a shared one (FOR SHARE),
    // or concurrent refreshes could both proceed.
    expect(mockLockedRows).toHaveBeenCalledWith("update");
  });

  it("uses the token another worker refreshed while it waited for the lock", async () => {
    mockFindFirst.mockResolvedValueOnce(connection({ accessTokenExpiresAt: minutesFromNow(1) }));
    mockLockedRows.mockResolvedValueOnce([
      connection({ accessToken: encryptCredential("shpat_from_other_worker"), accessTokenExpiresAt: minutesFromNow(60) }),
    ]);

    await expect(getShopifyAccessToken("conn-1")).resolves.toBe("shpat_from_other_worker");
    expect(refreshShopifyAccessToken).not.toHaveBeenCalled();
    expect(mockTxSet).not.toHaveBeenCalled();
  });

  it("migrates a legacy non-expiring token on first use", async () => {
    const legacy = connection({
      accessToken: encryptCredential("shpat_legacy"),
      accessTokenExpiresAt: null,
      refreshToken: null,
      refreshTokenExpiresAt: null,
    });
    mockFindFirst.mockResolvedValueOnce(legacy);
    mockLockedRows.mockResolvedValueOnce([legacy]);
    vi.mocked(migrateToExpiringOfflineToken).mockResolvedValueOnce(newTokenSet);

    await expect(getShopifyAccessToken("conn-1")).resolves.toBe("shpat_new");
    expect(migrateToExpiringOfflineToken).toHaveBeenCalledWith(
      "test-shop.myshopify.com",
      "client-id",
      "client-secret",
      "shpat_legacy"
    );
    expect(refreshShopifyAccessToken).not.toHaveBeenCalled();
  });

  it("marks the connection for reauthorization when Shopify rejects the refresh", async () => {
    const expired = connection({ accessTokenExpiresAt: minutesFromNow(-10) });
    mockFindFirst.mockResolvedValueOnce(expired);
    mockLockedRows.mockResolvedValueOnce([expired]);
    vi.mocked(refreshShopifyAccessToken).mockRejectedValueOnce(
      new ShopifyTokenRejectedError('Shopify rejected the token request: 401 {"error":"invalid_request"}')
    );

    const error = await getShopifyAccessToken("conn-1").catch((caught) => caught);

    expect(error).toBeInstanceOf(ShopifyReauthorizationRequiredError);
    expect(error.message).toBe("Shopify connection for test-shop.myshopify.com needs to be reauthorized");
    expect(mockTxSet).toHaveBeenCalledWith({ reauthorizationRequiredAt: now });

    // The reauthorization error must come from the caller unwrapping the
    // transaction's result, not from the transaction callback itself
    // throwing — a throw there would roll back the write above.
    await expect(vi.mocked(db.transaction).mock.results[0].value).resolves.toEqual({
      reauthorizationRequiredFor: "test-shop.myshopify.com",
    });
  });

  it("throws without calling Shopify when the connection is already marked", async () => {
    mockFindFirst.mockResolvedValueOnce(connection({ reauthorizationRequiredAt: minutesFromNow(-60) }));

    await expect(getShopifyAccessToken("conn-1")).rejects.toBeInstanceOf(ShopifyReauthorizationRequiredError);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("forces a refresh only when the rejected token is still the stored one", async () => {
    mockFindFirst.mockResolvedValueOnce(connection());
    mockLockedRows.mockResolvedValueOnce([connection()]);
    vi.mocked(refreshShopifyAccessToken).mockResolvedValueOnce(newTokenSet);

    await expect(getShopifyAccessToken("conn-1", { rejectedAccessToken: "shpat_current" })).resolves.toBe("shpat_new");

    mockFindFirst.mockResolvedValueOnce(connection());
    await expect(getShopifyAccessToken("conn-1", { rejectedAccessToken: "shpat_older" })).resolves.toBe(
      "shpat_current"
    );
    expect(refreshShopifyAccessToken).toHaveBeenCalledTimes(1);
  });

  it("rethrows a transient refresh failure without writing", async () => {
    const expired = connection({ accessTokenExpiresAt: minutesFromNow(-1) });
    mockFindFirst.mockResolvedValueOnce(expired);
    mockLockedRows.mockResolvedValueOnce([expired]);
    vi.mocked(refreshShopifyAccessToken).mockRejectedValueOnce(new Error("Shopify token request failed: 503 unavailable"));

    await expect(getShopifyAccessToken("conn-1")).rejects.toThrow("Shopify token request failed: 503 unavailable");
    expect(mockTxSet).not.toHaveBeenCalled();
  });

  it("checks the encryption key before calling Shopify", async () => {
    // A legacy row's accessToken is stored as plaintext, and
    // decryptCredential passes plaintext through without touching the
    // encryption key — so this has to be a legacy (migration) row to prove
    // assertCredentialEncryptionKey() itself is what guards the call, not
    // an incidental decrypt failure on an encrypted refresh token.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const legacy = connection({
      accessToken: "shpat_legacy",
      accessTokenExpiresAt: null,
      refreshToken: null,
      refreshTokenExpiresAt: null,
    });
    mockFindFirst.mockResolvedValueOnce(legacy);
    mockLockedRows.mockResolvedValueOnce([legacy]);
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", "");

    await expect(getShopifyAccessToken("conn-1")).rejects.toThrow(
      "CREDENTIALS_ENCRYPTION_KEY environment variable is not set"
    );
    expect(migrateToExpiringOfflineToken).not.toHaveBeenCalled();
    expect(refreshShopifyAccessToken).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe("withShopifyAccessToken", () => {
  it("retries once with a refreshed token after a 401", async () => {
    mockFindFirst.mockResolvedValueOnce(connection()).mockResolvedValueOnce(connection());
    mockLockedRows.mockResolvedValueOnce([connection()]);
    vi.mocked(refreshShopifyAccessToken).mockResolvedValueOnce(newTokenSet);
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new ShopifyUnauthorizedError("Shopify GraphQL request failed: 401 Invalid API key or access token"))
      .mockResolvedValueOnce("done");

    await expect(withShopifyAccessToken("conn-1", operation)).resolves.toBe("done");
    expect(operation).toHaveBeenNthCalledWith(1, "shpat_current");
    expect(operation).toHaveBeenNthCalledWith(2, "shpat_new");
  });

  it("doesn't refresh for errors other than 401", async () => {
    mockFindFirst.mockResolvedValueOnce(connection());
    const operation = vi.fn().mockRejectedValueOnce(new Error("Shopify GraphQL error: Throttled"));

    await expect(withShopifyAccessToken("conn-1", operation)).rejects.toThrow("Shopify GraphQL error: Throttled");
    expect(operation).toHaveBeenCalledTimes(1);
    expect(refreshShopifyAccessToken).not.toHaveBeenCalled();
  });

  it("propagates a second 401 after the retry without a third attempt", async () => {
    mockFindFirst.mockResolvedValueOnce(connection()).mockResolvedValueOnce(connection());
    mockLockedRows.mockResolvedValueOnce([connection()]);
    vi.mocked(refreshShopifyAccessToken).mockResolvedValueOnce(newTokenSet);
    const secondUnauthorized = new ShopifyUnauthorizedError(
      "Shopify GraphQL request failed: 401 Invalid API key or access token"
    );
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new ShopifyUnauthorizedError("Shopify GraphQL request failed: 401 Invalid API key or access token"))
      .mockRejectedValueOnce(secondUnauthorized);

    await expect(withShopifyAccessToken("conn-1", operation)).rejects.toBe(secondUnauthorized);
    expect(operation).toHaveBeenCalledTimes(2);
    expect(refreshShopifyAccessToken).toHaveBeenCalledTimes(1);
  });
});
