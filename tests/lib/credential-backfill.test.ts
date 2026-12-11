import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import { db } from "@/lib/db";
import { shopifyConnections, shipstationConnections } from "@/drizzle/schema";
import { decryptCredential, encryptCredential } from "@/lib/credential-encryption";
import {
  encryptPlaintextConnectionCredentials,
  verifyConnectionCredentialsDecrypt,
} from "@/lib/credential-backfill";

const mockFrom = vi.fn();
const mockReturning = vi.fn();
const mockWhere = vi.fn(() => ({ returning: mockReturning }));
const mockSet = vi.fn(() => ({ where: mockWhere }));

vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(() => ({ from: mockFrom })),
    update: vi.fn(() => ({ set: mockSet })),
  },
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: vi.fn((column: unknown, value: unknown) => ({ eq: [column, value] })),
    and: vi.fn((...conditions: unknown[]) => ({ and: conditions })),
  };
});

function mockRows(shopifyRows: unknown[], shipstationRows: unknown[]) {
  mockFrom.mockImplementation(async (table: unknown) =>
    table === shopifyConnections ? shopifyRows : shipstationRows
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));
  mockReturning.mockResolvedValue([{ id: "updated" }]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("encryptPlaintextConnectionCredentials", () => {
  it("encrypts a plaintext Shopify token with a compare-and-swap on the value it read", async () => {
    mockRows([{ id: "shop-conn-1", accessToken: "shpat_plain" }], []);

    const result = await encryptPlaintextConnectionCredentials();

    expect(result).toEqual({ shopifyConnectionsEncrypted: 1, shipstationConnectionsEncrypted: 0 });
    expect(db.update).toHaveBeenCalledWith(shopifyConnections);
    const [setArg] = mockSet.mock.calls[0] as unknown as [{ accessToken: string }];
    expect(setArg.accessToken.startsWith("enc:v1:")).toBe(true);
    expect(decryptCredential(setArg.accessToken)).toBe("shpat_plain");
    expect(mockWhere).toHaveBeenCalledWith({
      and: [
        { eq: [shopifyConnections.id, "shop-conn-1"] },
        { eq: [shopifyConnections.accessToken, "shpat_plain"] },
      ],
    });
  });

  it("skips rows whose credentials are already encrypted", async () => {
    mockRows(
      [{ id: "shop-conn-1", accessToken: encryptCredential("shpat_x") }],
      [{ id: "ss-conn-1", apiKey: encryptCredential("key"), apiSecret: encryptCredential("secret") }]
    );

    const result = await encryptPlaintextConnectionCredentials();

    expect(result).toEqual({ shopifyConnectionsEncrypted: 0, shipstationConnectionsEncrypted: 0 });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("encrypts only the plaintext ShipStation field and matches both read values", async () => {
    const alreadyEncryptedSecret = encryptCredential("secret");
    mockRows([], [{ id: "ss-conn-1", apiKey: "plain-key", apiSecret: alreadyEncryptedSecret }]);

    const result = await encryptPlaintextConnectionCredentials();

    expect(result).toEqual({ shopifyConnectionsEncrypted: 0, shipstationConnectionsEncrypted: 1 });
    expect(db.update).toHaveBeenCalledWith(shipstationConnections);
    const [setArg] = mockSet.mock.calls[0] as unknown as [{ apiKey: string; apiSecret: string }];
    expect(decryptCredential(setArg.apiKey)).toBe("plain-key");
    expect(setArg.apiSecret).toBe(alreadyEncryptedSecret);
    expect(mockWhere).toHaveBeenCalledWith({
      and: [
        { eq: [shipstationConnections.id, "ss-conn-1"] },
        { eq: [shipstationConnections.apiKey, "plain-key"] },
        { eq: [shipstationConnections.apiSecret, alreadyEncryptedSecret] },
      ],
    });
  });

  it("encrypts both ShipStation fields when both are plaintext", async () => {
    mockRows([], [{ id: "ss-conn-1", apiKey: "plain-key", apiSecret: "plain-secret" }]);

    const result = await encryptPlaintextConnectionCredentials();

    expect(result).toEqual({ shopifyConnectionsEncrypted: 0, shipstationConnectionsEncrypted: 1 });
    expect(mockSet).toHaveBeenCalledTimes(1);
    const [setArg] = mockSet.mock.calls[0] as unknown as [{ apiKey: string; apiSecret: string }];
    expect(decryptCredential(setArg.apiKey)).toBe("plain-key");
    expect(decryptCredential(setArg.apiSecret)).toBe("plain-secret");
    expect(mockWhere).toHaveBeenCalledWith({
      and: [
        { eq: [shipstationConnections.id, "ss-conn-1"] },
        { eq: [shipstationConnections.apiKey, "plain-key"] },
        { eq: [shipstationConnections.apiSecret, "plain-secret"] },
      ],
    });
  });

  it("doesn't count a row whose value changed concurrently (update matched nothing)", async () => {
    mockRows([{ id: "shop-conn-1", accessToken: "shpat_plain" }], []);
    mockReturning.mockResolvedValueOnce([]);

    const result = await encryptPlaintextConnectionCredentials();

    expect(result.shopifyConnectionsEncrypted).toBe(0);
  });
});

describe("verifyConnectionCredentialsDecrypt", () => {
  it("passes when every credential is encrypted under the current key", async () => {
    mockRows(
      [{ id: "shop-conn-1", accessToken: encryptCredential("shpat_x"), refreshToken: null }],
      [{ id: "ss-conn-1", apiKey: encryptCredential("key"), apiSecret: encryptCredential("secret") }]
    );

    await expect(verifyConnectionCredentialsDecrypt()).resolves.toBeUndefined();
  });

  it("throws naming a row that's still plaintext", async () => {
    mockRows([{ id: "shop-conn-1", accessToken: "shpat_plain", refreshToken: null }], []);

    await expect(verifyConnectionCredentialsDecrypt()).rejects.toThrow(
      "shopify_connections.access_token for row shop-conn-1 is not encrypted"
    );
  });

  it("throws naming a row encrypted under a different key", async () => {
    const encryptedUnderOldKey = encryptCredential("secret");
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));
    mockRows([], [{ id: "ss-conn-1", apiKey: encryptCredential("key"), apiSecret: encryptedUnderOldKey }]);

    await expect(verifyConnectionCredentialsDecrypt()).rejects.toThrow(
      "shipstation_connections.api_secret for row ss-conn-1 could not be decrypted"
    );
  });

  it("throws naming a refresh token that won't decrypt", async () => {
    const encryptedUnderOldKey = encryptCredential("shprt_old");
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));
    mockRows([{ id: "shop-conn-1", accessToken: encryptCredential("shpat_x"), refreshToken: encryptedUnderOldKey }], []);

    await expect(verifyConnectionCredentialsDecrypt()).rejects.toThrow(
      "shopify_connections.refresh_token for row shop-conn-1 could not be decrypted"
    );
  });
});
