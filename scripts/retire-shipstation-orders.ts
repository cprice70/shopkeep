/**
 * Removes the ShipStation copies of one channel's orders after that channel
 * has been moved to the sync service (scripts/set-channel-order-owner.ts)
 * and the replayed feed has been pulled. Dry run by default: prints every
 * matched pair, which column matched and whether totals agree, plus the
 * ShipStation orders it would keep. Pass --confirm to delete the matches.
 *
 * Needs DATABASE_URL, e.g.:
 *   npx tsx --env-file=.env.production.local scripts/retire-shipstation-orders.ts <organizationId> etsy
 *   npx tsx --env-file=.env.production.local scripts/retire-shipstation-orders.ts <organizationId> etsy --confirm
 */
import { channelEnum } from "@/drizzle/schema";
import { retireShadowedShipStationOrders } from "@/lib/order-retire";

type Channel = (typeof channelEnum.enumValues)[number];

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const confirm = args.includes("--confirm");
  const [organizationId, channel] = args.filter((arg) => arg !== "--confirm");

  if (!organizationId || !channelEnum.enumValues.includes(channel as Channel)) {
    throw new Error(
      `Usage: retire-shipstation-orders.ts <organizationId> <${channelEnum.enumValues.join("|")}> [--confirm]`
    );
  }

  const result = await retireShadowedShipStationOrders(organizationId, channel as Channel, { confirm });

  console.table(
    result.matched.map((pair) => ({
      orderNumber: pair.orderNumber,
      matchedOn: pair.matchedOn,
      shipstationTotal: pair.shipstationTotal,
      syncServiceTotal: pair.syncServiceTotal,
      totalsMatch: pair.totalsMatch,
    }))
  );
  const mismatched = result.matched.filter((pair) => !pair.totalsMatch).length;
  console.log(
    `${channel}: ${result.matched.length} matched (${mismatched} with differing totals), ` +
      `${result.unmatched.length} unmatched kept, ${result.ambiguous.length} ambiguous kept.`
  );
  if (result.ambiguous.length > 0) {
    console.log("Ambiguous order numbers:", result.ambiguous.map((order) => order.orderNumber).join(", "));
  }
  console.log(
    result.applied
      ? `Deleted ${result.matched.length} ShipStation order(s).`
      : "Dry run: nothing deleted. Re-run with --confirm to delete the matched ShipStation orders."
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Retiring ShipStation orders failed:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
