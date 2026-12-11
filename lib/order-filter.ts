import { orderStatusDisplay, type OrderStatusInput } from "@/lib/display-labels";
import { isDueByTomorrow } from "@/lib/ship-by";
import { isOursToShip, isSyncedSource, type WaitingOrderInput, type WaitingScope } from "@/lib/waiting-orders";

export type StatusFilter = "all" | "Waiting to ship" | "Partly shipped" | "Shipped" | "Cancelled" | "Refunded" | "Other";

const KNOWN_STATUSES = ["Waiting to ship", "Partly shipped", "Shipped", "Cancelled", "Refunded"] as const;

/** "Other" covers any status outside the known labels, so those orders can still be found. */
export const STATUS_FILTERS: Exclude<StatusFilter, "all">[] = [...KNOWN_STATUSES, "Other"];

function matchesStatus(order: OrderStatusInput, status: StatusFilter, synced: boolean) {
  if (status === "all") return true;
  const label = orderStatusDisplay(order, synced).label;
  if (status === "Other") return !(KNOWN_STATUSES as readonly string[]).includes(label);
  return label === status;
}

export interface OrderFilter {
  /** Free text matched against the order number. */
  query: string;
  status: StatusFilter;
  /** "all" or a raw channel value. */
  channel: string;
  /** Only orders still to ship whose deadline falls before the end of tomorrow. */
  dueByTomorrow: boolean;
}

/** Lower-cased, trimmed, without a leading "#", so "#1038", "1038" and " #1038 " all match. */
const searchKey = (value: string) => value.trim().toLowerCase().replace(/^#/, "");

/**
 * `scope` is the dashboard's waiting scope, or null while it is not known; the due filter counts only what the
 * dashboard counts, and the status filter matches the badge, which reads differently once a source is disconnected.
 */
export function filterOrders<
  T extends WaitingOrderInput & { orderNumber: string; channel: string; shipBy: string | null } & OrderStatusInput,
>(orders: T[], filter: OrderFilter, scope: WaitingScope | null = null, now: Date = new Date()): T[] {
  const query = searchKey(filter.query);
  return orders.filter(
    (order) =>
      (!query || searchKey(order.orderNumber).includes(query)) &&
      matchesStatus(order, filter.status, isSyncedSource(order, scope)) &&
      (filter.channel === "all" || order.channel === filter.channel) &&
      (!filter.dueByTomorrow || (isOursToShip(order, scope) && isDueByTomorrow(order.shipBy, now)))
  );
}
