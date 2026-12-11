import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import {
  ENCRYPTED_CREDENTIAL_PREFIX,
  assertCredentialEncryptionKey,
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
} from "@/lib/credential-encryption";

const testKey = crypto.randomBytes(32).toString("base64");

function tamperPart(storedValue: string, partIndex: number): string {
  const parts = storedValue.slice(ENCRYPTED_CREDENTIAL_PREFIX.length).split(":");
  const bytes = Buffer.from(parts[partIndex], "base64");
  bytes[0] ^= 0xff;
  parts[partIndex] = bytes.toString("base64");
  return `${ENCRYPTED_CREDENTIAL_PREFIX}${parts.join(":")}`;
}

beforeEach(() => {
  vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", testKey);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("encryptCredential / decryptCredential", () => {
  it.each(["shpat_0123456789abcdef", "", "clé-🔑:with:colons"])("round-trips %j", (plaintext) => {
    expect(decryptCredential(encryptCredential(plaintext))).toBe(plaintext);
  });

  it("prefixes the stored value and doesn't expose the plaintext", () => {
    const storedValue = encryptCredential("shpat_0123456789abcdef");

    expect(storedValue.startsWith("enc:v1:")).toBe(true);
    expect(storedValue).not.toContain("shpat_0123456789abcdef");
    expect(storedValue.slice(ENCRYPTED_CREDENTIAL_PREFIX.length).split(":")).toHaveLength(3);
  });

  it("uses a fresh IV for every encryption", () => {
    const first = encryptCredential("same-secret");
    const second = encryptCredential("same-secret");

    expect(first).not.toBe(second);
    expect(decryptCredential(first)).toBe("same-secret");
    expect(decryptCredential(second)).toBe("same-secret");
  });

  it("throws when the ciphertext is tampered with", () => {
    expect(() => decryptCredential(tamperPart(encryptCredential("secret"), 2))).toThrow();
  });

  it("throws when the auth tag is tampered with", () => {
    expect(() => decryptCredential(tamperPart(encryptCredential("secret"), 1))).toThrow();
  });

  it("throws when decrypting with a different key", () => {
    const storedValue = encryptCredential("secret");
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(32).toString("base64"));

    expect(() => decryptCredential(storedValue)).toThrow();
  });

  it("throws on a malformed encrypted value", () => {
    expect(() => decryptCredential("enc:v1:not-enough-parts")).toThrow("Malformed encrypted credential");
  });

  it("throws when the IV or auth tag has the wrong length", () => {
    const [iv, authTag, ciphertext] = encryptCredential("secret")
      .slice(ENCRYPTED_CREDENTIAL_PREFIX.length)
      .split(":");
    const truncatedIv = Buffer.from(iv, "base64").subarray(0, 8).toString("base64");
    const truncatedAuthTag = Buffer.from(authTag, "base64").subarray(0, 12).toString("base64");

    expect(() => decryptCredential(`${ENCRYPTED_CREDENTIAL_PREFIX}${truncatedIv}:${authTag}:${ciphertext}`)).toThrow(
      "Malformed encrypted credential"
    );
    expect(() => decryptCredential(`${ENCRYPTED_CREDENTIAL_PREFIX}${iv}:${truncatedAuthTag}:${ciphertext}`)).toThrow(
      "Malformed encrypted credential"
    );
  });
});

describe("decryptCredential with a plaintext value", () => {
  it("throws instead of returning the value", () => {
    expect(() => decryptCredential("legacy-plaintext-token")).toThrow("Connection credential is not encrypted");
  });
});

describe("CREDENTIALS_ENCRYPTION_KEY validation", () => {
  it("throws when the key is not set", () => {
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", "");

    expect(() => encryptCredential("secret")).toThrow(
      "CREDENTIALS_ENCRYPTION_KEY environment variable is not set"
    );
  });

  it("throws when the key isn't 32 bytes", () => {
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", crypto.randomBytes(16).toString("base64"));

    expect(() => encryptCredential("secret")).toThrow(
      "CREDENTIALS_ENCRYPTION_KEY must be 32 bytes, base64-encoded"
    );
  });
});

describe("isEncryptedCredential", () => {
  it("recognizes the enc:v1: prefix", () => {
    expect(isEncryptedCredential(encryptCredential("secret"))).toBe(true);
    expect(isEncryptedCredential("shpat_plaintext")).toBe(false);
  });
});

describe("assertCredentialEncryptionKey", () => {
  it("passes with a valid key and throws without one", () => {
    expect(() => assertCredentialEncryptionKey()).not.toThrow();
    vi.stubEnv("CREDENTIALS_ENCRYPTION_KEY", "");
    expect(() => assertCredentialEncryptionKey()).toThrow("CREDENTIALS_ENCRYPTION_KEY environment variable is not set");
  });
});
