import crypto from "crypto";

/**
 * Application-level encryption for third-party credentials stored in the
 * database (shopify_connections.access_token,
 * shipstation_connections.api_key / api_secret).
 *
 * Stored format: "enc:v1:<iv base64>:<auth tag base64>:<ciphertext base64>".
 * The version segment leaves room for a future format (e.g. with a key id
 * for rotation) to coexist with v1 values.
 */
export const ENCRYPTED_CREDENTIAL_PREFIX = "enc:v1:";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

// Read lazily rather than at import so builds and tests that never touch
// credentials don't need the key set.
function getEncryptionKey(): Buffer {
  const encodedKey = process.env.CREDENTIALS_ENCRYPTION_KEY;

  if (!encodedKey) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY environment variable is not set");
  }

  const key = Buffer.from(encodedKey, "base64");

  if (key.length !== KEY_BYTES) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  }

  return key;
}

/**
 * Throw now if CREDENTIALS_ENCRYPTION_KEY is missing or malformed. For
 * callers that are about to do something irreversible (like consuming a
 * Shopify refresh token) before they have anything to encrypt.
 */
export function assertCredentialEncryptionKey(): void {
  getEncryptionKey();
}

export function isEncryptedCredential(value: string): boolean {
  return value.startsWith(ENCRYPTED_CREDENTIAL_PREFIX);
}

export function encryptCredential(plaintext: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv, { authTagLength: AUTH_TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_CREDENTIAL_PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypt a stored credential. Throws if the value was tampered with,
 * truncated, or encrypted under a different key.
 */
export function decryptCredential(storedValue: string): string {
  if (!isEncryptedCredential(storedValue)) {
    throw new Error("Connection credential is not encrypted");
  }

  const parts = storedValue.slice(ENCRYPTED_CREDENTIAL_PREFIX.length).split(":");

  if (parts.length !== 3) {
    throw new Error("Malformed encrypted credential");
  }

  const [iv, authTag, ciphertext] = parts.map((part) => Buffer.from(part, "base64"));

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Malformed encrypted credential");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, getEncryptionKey(), iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
