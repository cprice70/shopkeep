export type Tone = "success" | "warning" | "danger" | "neutral";

export interface OrderStatusInput {
  cancelledAt: string | null;
  fulfillmentStatus: string | null;
  financialStatus: string | null;
}

const CHANNEL_LABELS: Record<string, string> = {
  amazon: "Amazon",
  shopify: "Shopify",
  walmart: "Walmart",
  tiktok: "TikTok Shop",
  etsy: "Etsy",
  in_person: "In person",
  shipstation: "ShipStation",
};

/** Lower-cases and treats spaces and hyphens as underscores, so "On Hold" and "on-hold" both read as on_hold. */
const normalize = (value: string | null | undefined) => (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Display name for a sales channel. Unknown channels read as plain words, never snake_case. */
export function channelLabel(channel: string | null | undefined): string {
  const key = normalize(channel);
  if (!key) return "Unknown";
  const known = CHANNEL_LABELS[key];
  if (known) return known;
  const words = key.replace(/_+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown";
}

const CANCELLED = new Set(["cancelled", "canceled"]);
const SHIPPED = new Set(["fulfilled", "shipped", "delivered", "completed"]);
const PARTLY_SHIPPED = new Set(["partially_fulfilled", "partial", "partially_shipped", "partiallyshipped"]);
// Every wording a connected channel uses for "paid for, not sent yet". These are the
// statuses isAwaitingShipment counts as waiting, so the badge and the waiting list agree.
const WAITING = new Set([
  "",
  "unfulfilled",
  "unshipped",
  "pending",
  "awaiting_shipment",
  "awaiting_payment",
  "on_hold",
  "pending_fulfillment",
]);

/**
 * Label and tone for an order's status, matched without regard to case.
 *
 * `synced` is false when the order's source is no longer connected. Nothing
 * updates such an order, so a saved status that was still open (waiting,
 * partly shipped, or one no channel is mapped for) says only where it stood
 * when the source went away, not where it stands now. A final status stays true.
 */
export function orderStatusDisplay(order: OrderStatusInput, synced = true): { label: string; tone: Tone } {
  const fulfillment = normalize(order.fulfillmentStatus);
  if (order.cancelledAt || CANCELLED.has(fulfillment)) return { label: "Cancelled", tone: "neutral" };
  if (normalize(order.financialStatus) === "refunded") return { label: "Refunded", tone: "neutral" };
  if (SHIPPED.has(fulfillment)) return { label: "Shipped", tone: "success" };
  if (!synced) return { label: "No longer synced", tone: "neutral" };
  if (PARTLY_SHIPPED.has(fulfillment)) return { label: "Partly shipped", tone: "warning" };
  if (WAITING.has(fulfillment)) return { label: "Waiting to ship", tone: "warning" };
  // A status no channel has been mapped for: show its own words rather than hiding it behind "Unknown".
  const words = fulfillment.replace(/_+/g, " ").trim();
  return { label: words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown", tone: "neutral" };
}
