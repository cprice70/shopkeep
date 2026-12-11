/**
 * Rewrites ordered_at / cancelled_at on ShipStation-sourced orders stored
 * while ShipStation's Pacific-time dates were read as UTC (7-8 hours
 * early). Re-fetches each connection's orders from ShipStation and
 * recomputes both columns; rows already correct are left alone, so it is
 * safe to re-run. Dry run by default: prints every change it would make.
 * Pass --confirm to write them. Omit the organizationId to repair every
 * ShipStation connection.
 *
 * Needs DATABASE_URL and CREDENTIALS_ENCRYPTION_KEY, e.g.:
 *   npx tsx --env-file=.env.production.local scripts/repair-shipstation-order-timestamps.ts [organizationId]
 *   npx tsx --env-file=.env.production.local scripts/repair-shipstation-order-timestamps.ts [organizationId] --confirm
 */
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { shipstationConnections } from "@/drizzle/schema";
import { decryptCredential } from "@/lib/credential-encryption";
import { repairOrderTimestamps } from "@/lib/shipstation-orders-sync";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const confirm = args.includes("--confirm");
  const [organizationId] = args.filter((arg) => arg !== "--confirm");

  const connections = await db.query.shipstationConnections.findMany({
    where: organizationId ? eq(shipstationConnections.organizationId, organizationId) : undefined,
  });

  if (connections.length === 0) {
    throw new Error(
      organizationId ? `No ShipStation connection for organization ${organizationId}` : "No ShipStation connections"
    );
  }

  let totalChanges = 0;

  for (const connection of connections) {
    const result = await repairOrderTimestamps(
      connection.organizationId,
      decryptCredential(connection.apiKey),
      decryptCredential(connection.apiSecret),
      { confirm }
    );

    console.log(`Organization ${connection.organizationId}: ${result.checked} ShipStation order(s) checked.`);
    if (result.changes.length > 0) {
      console.table(
        result.changes.map((change) => ({
          orderNumber: change.orderNumber,
          externalOrderId: change.externalOrderId,
          orderedAtBefore: change.orderedAtBefore.toISOString(),
          orderedAtAfter: change.orderedAtAfter.toISOString(),
          cancelledAtBefore: change.cancelledAtBefore?.toISOString() ?? null,
          cancelledAtAfter: change.cancelledAtAfter?.toISOString() ?? null,
        }))
      );
    }
    console.log(`${result.changes.length} order(s) ${confirm ? "updated" : "need updating"}.`);
    totalChanges += result.changes.length;
  }

  console.log(
    confirm
      ? `Updated ${totalChanges} ShipStation order(s).`
      : `Dry run: nothing written. Re-run with --confirm to update ${totalChanges} ShipStation order(s).`
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(
      "Repairing ShipStation order timestamps failed:",
      error instanceof Error ? error.message : String(error)
    );
    process.exit(1);
  });
