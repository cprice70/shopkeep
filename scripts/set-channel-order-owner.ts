/**
 * Sets which source owns one channel's orders for an organization -- the
 * per-channel cutover from ShipStation to the sync service. Moving a channel
 * to sync_service rewinds the sync service feed cursor so the orders it
 * skipped while ShipStation owned the channel are replayed on the next pull.
 * Idempotent.
 *
 * Needs DATABASE_URL, e.g.:
 *   npx tsx --env-file=.env.production.local scripts/set-channel-order-owner.ts <organizationId> etsy sync_service
 */
import { channelEnum, orderSourceEnum } from "@/drizzle/schema";
import { setChannelOrderOwner } from "@/lib/order-ownership";

type Channel = (typeof channelEnum.enumValues)[number];
type OrderSource = (typeof orderSourceEnum.enumValues)[number];

async function main(): Promise<void> {
  const [organizationId, channel, owner] = process.argv.slice(2);

  if (
    !organizationId ||
    !channelEnum.enumValues.includes(channel as Channel) ||
    !orderSourceEnum.enumValues.includes(owner as OrderSource)
  ) {
    throw new Error(
      `Usage: set-channel-order-owner.ts <organizationId> <${channelEnum.enumValues.join("|")}> <${orderSourceEnum.enumValues.join("|")}>`
    );
  }

  const result = await setChannelOrderOwner(organizationId, channel as Channel, owner as OrderSource);
  console.log(
    `${channel} orders: ${result.previousOwner} -> ${result.owner}.` +
      (result.replayQueued ? " Sync service feed rewound to 0; the next pull replays it." : "")
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Setting channel order owner failed:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
