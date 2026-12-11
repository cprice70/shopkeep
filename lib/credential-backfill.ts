import { db } from "@/lib/db";
import { shopifyConnections, shipstationConnections } from "@/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { decryptCredential, encryptCredential, isEncryptedCredential } from "@/lib/credential-encryption";

export interface CredentialBackfillResult {
  shopifyConnectionsEncrypted: number;
  shipstationConnectionsEncrypted: number;
}

/**
 * Encrypt any connection credentials still stored as plaintext. Each update
 * is a compare-and-swap on the values that were read, so a reconnect that
 * writes a fresh (already encrypted) credential mid-backfill wins instead
 * of being overwritten with the stale one. Safe to re-run.
 */
export async function encryptPlaintextConnectionCredentials(): Promise<CredentialBackfillResult> {
  let shopifyConnectionsEncrypted = 0;
  const shopifyRows = await db
    .select({ id: shopifyConnections.id, accessToken: shopifyConnections.accessToken })
    .from(shopifyConnections);

  for (const row of shopifyRows) {
    if (isEncryptedCredential(row.accessToken)) continue;

    const updated = await db
      .update(shopifyConnections)
      .set({ accessToken: encryptCredential(row.accessToken) })
      .where(and(eq(shopifyConnections.id, row.id), eq(shopifyConnections.accessToken, row.accessToken)))
      .returning({ id: shopifyConnections.id });

    shopifyConnectionsEncrypted += updated.length;
  }

  let shipstationConnectionsEncrypted = 0;
  const shipstationRows = await db
    .select({
      id: shipstationConnections.id,
      apiKey: shipstationConnections.apiKey,
      apiSecret: shipstationConnections.apiSecret,
    })
    .from(shipstationConnections);

  for (const row of shipstationRows) {
    const apiKeyIsPlaintext = !isEncryptedCredential(row.apiKey);
    const apiSecretIsPlaintext = !isEncryptedCredential(row.apiSecret);

    if (!apiKeyIsPlaintext && !apiSecretIsPlaintext) continue;

    const updated = await db
      .update(shipstationConnections)
      .set({
        apiKey: apiKeyIsPlaintext ? encryptCredential(row.apiKey) : row.apiKey,
        apiSecret: apiSecretIsPlaintext ? encryptCredential(row.apiSecret) : row.apiSecret,
      })
      .where(
        and(
          eq(shipstationConnections.id, row.id),
          eq(shipstationConnections.apiKey, row.apiKey),
          eq(shipstationConnections.apiSecret, row.apiSecret)
        )
      )
      .returning({ id: shipstationConnections.id });

    shipstationConnectionsEncrypted += updated.length;
  }

  return { shopifyConnectionsEncrypted, shipstationConnectionsEncrypted };
}

function assertDecryptable(column: string, rowId: string, value: string): void {
  if (!isEncryptedCredential(value)) {
    throw new Error(`${column} for row ${rowId} is not encrypted`);
  }

  try {
    decryptCredential(value);
  } catch (error) {
    throw new Error(
      `${column} for row ${rowId} could not be decrypted: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Confirm every stored credential is encrypted and decrypts under the
 * current key — catches rows still plaintext or written under a different
 * key (e.g. a preview environment sharing the database). Must pass in every
 * environment before the release that adds the CHECK constraints requiring
 * encrypted credentials, since that migration fails on any plaintext row.
 */
export async function verifyConnectionCredentialsDecrypt(): Promise<void> {
  const shopifyRows = await db
    .select({ id: shopifyConnections.id, accessToken: shopifyConnections.accessToken, refreshToken: shopifyConnections.refreshToken })
    .from(shopifyConnections);

  for (const row of shopifyRows) {
    assertDecryptable("shopify_connections.access_token", row.id, row.accessToken);
    if (row.refreshToken !== null) {
      assertDecryptable("shopify_connections.refresh_token", row.id, row.refreshToken);
    }
  }

  const shipstationRows = await db
    .select({
      id: shipstationConnections.id,
      apiKey: shipstationConnections.apiKey,
      apiSecret: shipstationConnections.apiSecret,
    })
    .from(shipstationConnections);

  for (const row of shipstationRows) {
    assertDecryptable("shipstation_connections.api_key", row.id, row.apiKey);
    assertDecryptable("shipstation_connections.api_secret", row.id, row.apiSecret);
  }
}
