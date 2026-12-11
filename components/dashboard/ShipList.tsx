import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { channelLabel } from "@/lib/display-labels";
import { formatWaiting } from "@/lib/format-waiting";
import { formatShipBy } from "@/lib/ship-by";
import { capOrders, groupByShipBy, type ShipGroupKey } from "@/lib/ship-groups";

export interface WaitingOrder {
  id: string;
  orderNumber: string;
  channel: string;
  orderedAt: string;
  /** Units in the order, or null when not known. */
  itemCount: number | null;
  /** True when the order holds a product there is not enough stock for. */
  blocked: boolean;
  /** When the marketplace wants it shipped by, or null when it gave no deadline. */
  shipBy: string | null;
}

const URGENT: ShipGroupKey[] = ["overdue", "today", "tomorrow"];
const CAPPED: ShipGroupKey[] = ["later", "none"];

function meta(order: WaitingOrder): string {
  const channel = channelLabel(order.channel);
  if (order.itemCount === null) return channel;
  return `${channel}, ${order.itemCount} ${order.itemCount === 1 ? "item" : "items"}`;
}

function Row({ order, group, now }: { order: WaitingOrder; group: ShipGroupKey; now: Date }) {
  const right =
    group === "later"
      ? formatShipBy(order.shipBy, now).label
      : `waited ${formatWaiting(order.orderedAt, now).toLowerCase()}`;
  return (
    <li className="sk-ship__row">
      <div>
        <Link className="sk-ship__order" href={`/dashboard/orders/${order.id}`}>
          {order.orderNumber}
        </Link>
        <div className="sk-ship__meta">{meta(order)}</div>
        {order.blocked ? <div className="sk-ship__blocked">Waiting on a print</div> : null}
      </div>
      <div className="sk-ship__when">{right}</div>
    </li>
  );
}

/** Waiting orders grouped by the day they need to ship. */
export function ShipList({ orders, now = new Date() }: { orders: WaitingOrder[]; now?: Date }) {
  const groups = groupByShipBy(orders, now);
  return (
    <section>
      <h2 className="sk-section-title">Ship these</h2>
      <p className="sk-section-hint">Grouped by ship-by date.</p>
      {groups.length === 0 ? (
        <EmptyState title="Nothing waiting to ship">New orders appear here as they come in.</EmptyState>
      ) : (
        groups.map((group) => {
          const { shown, hidden } = CAPPED.includes(group.key)
            ? capOrders(group.orders)
            : { shown: group.orders, hidden: 0 };
          return (
            <div key={group.key}>
              <h3 className={URGENT.includes(group.key) ? "sk-ship__day is-urgent" : "sk-ship__day"}>{group.label}</h3>
              <ul className="sk-ship">
                {shown.map((order) => (
                  <Row key={order.id} order={order} group={group.key} now={now} />
                ))}
              </ul>
              {hidden > 0 ? (
                <p className="sk-ship__more">
                  {hidden} more. <Link href="/dashboard/orders">View all orders</Link>
                </p>
              ) : null}
            </div>
          );
        })
      )}
    </section>
  );
}
