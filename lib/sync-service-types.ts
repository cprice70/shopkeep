/**
 * Wire types for shop-service's feed (GET /v1/feed and the webhook push).
 * Mirrors shop-service's src/feed/events.ts (event type strings) and
 * src/intake/orders.ts / src/intake/listings.ts (payload shapes) -- Date
 * fields travel as ISO strings over JSON, so they're typed as string here.
 */

export type EventType =
  | "order.upserted"
  | "listing.upserted"
  | "listing.removed"
  | "connection.status_changed"
  | "connection.issue_opened"
  | "connection.issue_resolved";

export interface FeedEvent {
  seq: number;
  type: string;
  channel: string | null;
  // connectionId/externalAccountId identify shop-service's own connection
  // row. ShopKeep has exactly one subscription per organization and never
  // needs to disambiguate between multiple marketplace connections, so both
  // are intentionally unused here.
  connectionId: string | null;
  externalAccountId: string | null;
  occurredAt: string;
  payload: unknown;
}

export interface WireOrderLine {
  lineId: string;
  sku: string | null;
  externalId: string | null;
  externalVariantId: string | null;
  quantity: number;
  price: string | null;
  title: string | null;
  action: "sale" | "cancel" | "none";
  fulfillment: "mfn" | "fba" | null;
}

export interface WireOrder {
  externalOrderId: string;
  orderNumber: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: string | null;
  currency: string | null;
  orderedAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  /** When the marketplace wants the order shipped by. Absent on events that predate the field. */
  shipBy?: string | null;
  lines: WireOrderLine[];
}

export interface WireListing {
  externalSku: string;
  externalVariantId: string;
  externalId: string | null;
  title: string | null;
  barcode: string | null;
  status: string | null;
  quantity: number | null;
  fulfillmentType: string | null;
  updatedAt: string;
}

export interface WireListingRemoved {
  externalSku: string;
  externalVariantId: string;
  removedAt: string;
}

export interface FeedPageBody {
  events: FeedEvent[];
  next_cursor: number;
  remote_tenant_id: string;
}
