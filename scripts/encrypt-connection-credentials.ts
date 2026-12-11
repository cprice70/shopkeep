/**
 * One-time backfill: encrypts plaintext connection credentials, then
 * verifies every stored credential decrypts under CREDENTIALS_ENCRYPTION_KEY.
 * Idempotent. Must succeed in every environment before deploying the release
 * that adds CHECK constraints requiring encrypted credentials.
 *
 * Needs DATABASE_URL and CREDENTIALS_ENCRYPTION_KEY, e.g.:
 *   npx tsx --env-file=.env.production.local scripts/encrypt-connection-credentials.ts
 */
import {
  encryptPlaintextConnectionCredentials,
  verifyConnectionCredentialsDecrypt,
} from "@/lib/credential-backfill";

async function main(): Promise<void> {
  const result = await encryptPlaintextConnectionCredentials();
  console.log(
    `Encrypted ${result.shopifyConnectionsEncrypted} Shopify and ${result.shipstationConnectionsEncrypted} ShipStation connection(s).`
  );

  await verifyConnectionCredentialsDecrypt();
  console.log("Verified every stored connection credential decrypts with the current key.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Credential encryption backfill failed:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
