const HOUR_MS = 3_600_000;

/** How long an order has waited, in whole hours up to a day and whole days after: "9 hours", "2 days". */
export function formatWaiting(orderedAt: string | Date, now: Date = new Date()): string {
  const ordered = orderedAt instanceof Date ? orderedAt : new Date(orderedAt);
  const hours = Math.floor((now.getTime() - ordered.getTime()) / HOUR_MS);
  if (!Number.isFinite(hours) || hours < 1) return "Under 1 hour";
  if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}
