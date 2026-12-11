import { eq, sql } from "drizzle-orm";
import { db } from "./db";
import {
  channelEnum,
  channelOrderOwners,
  orderSourceEnum,
  shipstationConnections,
  syncServiceConnections,
} from "@/drizzle/schema";

type Channel = (typeof channelEnum.enumValues)[number];
export type OrderSource = (typeof orderSourceEnum.enumValues)[number];

/**
 * Loads which source owns each channel's orders for an organization and
 * returns a lookup. Two sources can deliver the same marketplace order
 * (ShipStation imports Amazon/Etsy/Walmart orders that the sync service also
 * emits), and the orders unique key includes source, so only the owner's
 * copy may be stored.
 *
 * An explicit channel_order_owners row wins. Without one, ShipStation owns
 * every channel while it is connected -- the behavior before per-channel
 * owners existed -- and the sync service owns everything otherwise. Moving a
 * channel off ShipStation is an explicit setChannelOrderOwner call, never a
 * side effect of connecting something.
 *
 * Reads two small queries once; callers hold the lookup for a page or a run.
 */
export async function loadOrderOwnership(organizationId: string): Promise<(channel: Channel) => OrderSource> {
  const [shipstationConnection, explicitOwners] = await Promise.all([
    db.query.shipstationConnections.findFirst({
      columns: { id: true },
      where: eq(shipstationConnections.organizationId, organizationId),
    }),
    db.query.channelOrderOwners.findMany({
      columns: { channel: true, owner: true },
      where: eq(channelOrderOwners.organizationId, organizationId),
    }),
  ]);

  const defaultOwner: OrderSource = shipstationConnection ? "shipstation" : "sync_service";
  const owners = new Map<Channel, OrderSource>(explicitOwners.map((row) => [row.channel, row.owner]));

  return (channel) => owners.get(channel) ?? defaultOwner;
}

export interface SetOwnerResult {
  previousOwner: OrderSource;
  owner: OrderSource;
  /** True when the sync service feed was rewound so it re-delivers this channel's orders. */
  replayQueued: boolean;
}

/**
 * Sets the owner of a channel's orders. When the sync service takes over a
 * channel, its feed cursor is rewound to 0: orders it delivered while
 * ShipStation owned the channel were skipped and the cursor moved past them,
 * so a replay is the only way to get them back. Replaying is safe -- every
 * feed write is an upsert by natural key (see lib/sync-service-apply.ts) --
 * and the next pull picks it up. The feed epoch is bumped in the same
 * transaction as the ownership change, so a pull already in flight (whose
 * ownership snapshot may predate this change) can't write its cursor over
 * the rewind.
 *
 * Existing ShipStation rows for the channel are left in place. Retiring them
 * needs a verified cross-source match key first (see the feed identity
 * contract notes), so that is a separate step.
 */
export async function setChannelOrderOwner(
  organizationId: string,
  channel: Channel,
  owner: OrderSource
): Promise<SetOwnerResult> {
  const previousOwner = (await loadOrderOwnership(organizationId))(channel);
  const replayQueued = owner === "sync_service" && previousOwner !== "sync_service";

  await db.transaction(async (tx) => {
    await tx
      .insert(channelOrderOwners)
      .values({ organizationId, channel, owner })
      .onConflictDoUpdate({
        target: [channelOrderOwners.organizationId, channelOrderOwners.channel],
        set: { owner, updatedAt: new Date() },
      });

    if (replayQueued) {
      await tx
        .update(syncServiceConnections)
        .set({ cursor: 0, feedEpoch: sql`${syncServiceConnections.feedEpoch} + 1` })
        .where(eq(syncServiceConnections.organizationId, organizationId));
    }
  });

  return { previousOwner, owner, replayQueued };
}

export interface RemoveShipStationResult {
  /** Channels ShipStation owned that now belong to the sync service. */
  handedOff: Channel[];
  /** True when the sync service feed was rewound so it re-delivers those channels' orders. */
  replayQueued: boolean;
}

/**
 * Deletes the organization's ShipStation connection and gives every channel
 * it owned to the sync service. Deleting the row alone would flip those
 * channels' default owner without a replay, losing the orders the feed
 * skipped while ShipStation owned them; so each one gets an explicit
 * sync_service row and the feed is rewound, exactly as setChannelOrderOwner
 * does, in one transaction with the delete.
 */
export async function removeShipStationConnection(organizationId: string): Promise<RemoveShipStationResult> {
  const ownerOf = await loadOrderOwnership(organizationId);
  const handedOff = channelEnum.enumValues.filter((channel) => ownerOf(channel) === "shipstation");
  const replayQueued = handedOff.length > 0;

  await db.transaction(async (tx) => {
    if (replayQueued) {
      await tx
        .insert(channelOrderOwners)
        .values(handedOff.map((channel) => ({ organizationId, channel, owner: "sync_service" as const })))
        .onConflictDoUpdate({
          target: [channelOrderOwners.organizationId, channelOrderOwners.channel],
          set: { owner: "sync_service", updatedAt: new Date() },
        });

      await tx
        .update(syncServiceConnections)
        .set({ cursor: 0, feedEpoch: sql`${syncServiceConnections.feedEpoch} + 1` })
        .where(eq(syncServiceConnections.organizationId, organizationId));
    }

    await tx.delete(shipstationConnections).where(eq(shipstationConnections.organizationId, organizationId));
  });

  return { handedOff, replayQueued };
}
