/**
 * Fulfillment statuses meaning nothing is left to ship, lower-cased. Feed
 * orders carry each channel's own status text (Amazon "Shipped", Etsy
 * "Completed", Shopify "FULFILLED"), not ShipStation's "fulfilled".
 */
const NOTHING_TO_SHIP = new Set(["fulfilled", "shipped", "delivered", "completed", "cancelled", "canceled"]);

export function isAwaitingShipment(order: {
  cancelledAt: string | null;
  fulfillmentStatus: string | null;
  financialStatus: string | null;
}): boolean {
  if (order.cancelledAt || order.financialStatus === "refunded") return false;
  return !NOTHING_TO_SHIP.has(order.fulfillmentStatus?.toLowerCase() ?? "");
}
