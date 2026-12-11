import { dueCutoff, parseShipBy } from "@/lib/ship-by";

export type ShipGroupKey = "overdue" | "today" | "tomorrow" | "later" | "none";

export interface ShipGroup<T> {
  key: ShipGroupKey;
  label: string;
  orders: T[];
}

const GROUPS: { key: ShipGroupKey; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Ship today" },
  { key: "tomorrow", label: "Ship tomorrow" },
  { key: "later", label: "Later" },
  { key: "none", label: "No ship-by date" },
];

function classify(deadline: Date | null, now: Date): ShipGroupKey {
  if (deadline === null) return "none";
  const time = deadline.getTime();
  if (time < now.getTime()) return "overdue";
  const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  if (time < startOfTomorrow.getTime()) return "today";
  if (time < dueCutoff(now).getTime()) return "tomorrow";
  return "later";
}

function waited(orderedAt: string): number {
  const time = Date.parse(orderedAt);
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

/** Groups in fixed order; a group with no orders is left out. */
export function groupByShipBy<T extends { shipBy: string | null; orderedAt: string }>(
  orders: T[],
  now: Date = new Date()
): ShipGroup<T>[] {
  const entries = orders.map((order) => {
    const deadline = parseShipBy(order.shipBy);
    return { order, deadline: deadline ? deadline.getTime() : 0, key: classify(deadline, now) };
  });
  entries.sort((a, b) => a.deadline - b.deadline || waited(a.order.orderedAt) - waited(b.order.orderedAt));
  return GROUPS.map(({ key, label }) => ({
    key,
    label,
    orders: entries.filter((entry) => entry.key === key).map((entry) => entry.order),
  })).filter((group) => group.orders.length > 0);
}

/** Keeps input order. Every blocked order is kept; others fill up to `limit`. */
export function capOrders<T extends { blocked: boolean }>(
  orders: T[],
  limit: number = 6
): { shown: T[]; hidden: number } {
  const blockedCount = orders.filter((order) => order.blocked).length;
  let room = Math.max(0, limit - blockedCount);
  const shown = orders.filter((order) => {
    if (order.blocked) return true;
    if (room > 0) {
      room -= 1;
      return true;
    }
    return false;
  });
  return { shown, hidden: orders.length - shown.length };
}
