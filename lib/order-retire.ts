import { and, eq, inArray } from "drizzle-orm";
import { db } from "./db";
import { channelEnum, orders } from "@/drizzle/schema";
import { loadOrderOwnership } from "./order-ownership";

type Channel = (typeof channelEnum.enumValues)[number];

export interface RetiredPair {
  shipstationOrderId: string;
  syncServiceOrderId: string;
  orderNumber: string;
  /** Which sync service column held the ShipStation order number. */
  matchedOn: "order_number" | "external_order_id";
  totalsMatch: boolean;
  shipstationTotal: string;
  syncServiceTotal: string;
}

export interface UnretiredOrder {
  id: string;
  orderNumber: string;
  orderedAt: Date;
}

export interface RetireResult {
  /** ShipStation orders with exactly one sync service counterpart; deleted when applied. */
  matched: RetiredPair[];
  /** ShipStation orders with no counterpart -- history the sync service never had. Kept. */
  unmatched: UnretiredOrder[];
  /** ShipStation orders matching more than one sync service order. Kept for a person to look at. */
  ambiguous: UnretiredOrder[];
  applied: boolean;
}

/**
 * Removes the ShipStation copies of a channel's orders once the sync service
 * owns that channel and has replayed it. ShipStation stores its own numeric
 * id as external_order_id and the marketplace's order id as order_number,
 * so a ShipStation row is matched to the sync service row whose order_number
 * or external_order_id equals that marketplace id, within the same
 * organization and channel.
 *
 * Which sync service column carries the marketplace id has not been checked
 * against production rows, so the dry run (confirm: false) is the check:
 * it reports each pair with the column it matched on and whether the totals
 * agree, and deletes nothing. Only unambiguous matches are ever deleted;
 * unmatched ShipStation orders are kept as the channel's older history.
 * Line items go with their order (ON DELETE CASCADE).
 */
export async function retireShadowedShipStationOrders(
  organizationId: string,
  channel: Channel,
  { confirm }: { confirm: boolean }
): Promise<RetireResult> {
  const owner = (await loadOrderOwnership(organizationId))(channel);
  if (owner !== "sync_service") {
    throw new Error(`${channel} orders are owned by ${owner}; move the channel to sync_service first`);
  }

  const columns = { id: true, externalOrderId: true, orderNumber: true, totalPrice: true, orderedAt: true } as const;
  const [shipstationOrders, syncServiceOrders] = await Promise.all([
    db.query.orders.findMany({
      columns,
      where: and(eq(orders.organizationId, organizationId), eq(orders.channel, channel), eq(orders.source, "shipstation")),
    }),
    db.query.orders.findMany({
      columns,
      where: and(eq(orders.organizationId, organizationId), eq(orders.channel, channel), eq(orders.source, "sync_service")),
    }),
  ]);

  const matched: RetiredPair[] = [];
  const unmatched: UnretiredOrder[] = [];
  const ambiguous: UnretiredOrder[] = [];

  for (const shipstationOrder of shipstationOrders) {
    const key = shipstationOrder.orderNumber.trim();
    const candidates = syncServiceOrders.filter(
      (syncOrder) => syncOrder.orderNumber.trim() === key || syncOrder.externalOrderId.trim() === key
    );
    const summary = { id: shipstationOrder.id, orderNumber: shipstationOrder.orderNumber, orderedAt: shipstationOrder.orderedAt };

    if (candidates.length === 0) {
      unmatched.push(summary);
    } else if (candidates.length > 1) {
      ambiguous.push(summary);
    } else {
      const [syncOrder] = candidates;
      matched.push({
        shipstationOrderId: shipstationOrder.id,
        syncServiceOrderId: syncOrder.id,
        orderNumber: shipstationOrder.orderNumber,
        matchedOn: syncOrder.orderNumber.trim() === key ? "order_number" : "external_order_id",
        totalsMatch: shipstationOrder.totalPrice === syncOrder.totalPrice,
        shipstationTotal: shipstationOrder.totalPrice,
        syncServiceTotal: syncOrder.totalPrice,
      });
    }
  }

  if (confirm && matched.length > 0) {
    await db.delete(orders).where(
      and(
        eq(orders.organizationId, organizationId),
        eq(orders.source, "shipstation"),
        inArray(
          orders.id,
          matched.map((pair) => pair.shipstationOrderId)
        )
      )
    );
  }

  return { matched, unmatched, ambiguous, applied: confirm };
}
