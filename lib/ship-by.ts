import { channelLabel } from "@/lib/display-labels";

// A date, or a date-time with optional seconds, fraction and Z or +hh:mm offset. Four-digit years only.
const ISO_8601 =
  /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Reads a marketplace deadline. Only an ISO 8601 string that names a real
 * calendar day, and whose UTC year is 1 to 9999, gives a Date. Anything else
 * (a bare number, "12", a year 0 or expanded year, 30 February) is null, so it
 * can never be stored, shown as Overdue or counted as due.
 */
export function parseShipBy(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = ISO_8601.exec(value);
  if (!match) return null;
  if (Number(match[3]) > daysInMonth(Number(match[1]), Number(match[2]))) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const date = new Date(time);
  const utcYear = date.getUTCFullYear();
  return utcYear >= 1 && utcYear <= 9999 ? date : null;
}

/** First instant of the day after tomorrow, local time. Built from calendar fields, not by adding hours. */
export function dueCutoff(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 0, 0, 0, 0);
}

export function isDueByTomorrow(shipBy: string | null | undefined, now: Date = new Date()): boolean {
  const date = parseShipBy(shipBy);
  return date !== null && date.getTime() < dueCutoff(now).getTime();
}

export function formatShipBy(
  shipBy: string | null | undefined,
  now: Date = new Date()
): { label: string; overdue: boolean } {
  const date = parseShipBy(shipBy);
  if (!date) return { label: "No deadline", overdue: false };
  if (date.getTime() < now.getTime()) return { label: "Overdue", overdue: true };
  const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  if (date.getTime() < startOfTomorrow.getTime()) return { label: "Today", overdue: false };
  if (date.getTime() < dueCutoff(now).getTime()) return { label: "Tomorrow", overdue: false };
  return { label: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), overdue: false };
}

/** Null when every order has a deadline. */
export function noDeadlineNote(orders: { channel: string; shipBy: string | null }[]): string | null {
  const missing = orders.filter((order) => parseShipBy(order.shipBy) === null);
  if (missing.length === 0) return null;
  const channels = [...new Set(missing.map((order) => channelLabel(order.channel)))].sort((a, b) =>
    a.localeCompare(b)
  );
  const noun = missing.length === 1 ? "order has" : "orders have";
  return `${missing.length} waiting ${noun} no deadline (${channels.join(", ")})`;
}
