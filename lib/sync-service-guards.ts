import type { WireListing, WireListingRemoved, WireOrder } from "./sync-service-types";

// The largest value a Postgres `integer` column holds. A larger quantity from
// a marketplace would make the INSERT throw, and a throw inside the apply
// loop wedges the feed.
const INT4_MAX = 2_147_483_647;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isParseableDate(value: unknown): boolean {
  return typeof value === "string" && Number.isFinite(new Date(value).getTime());
}

function isInt4(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= INT4_MAX;
}

/**
 * Shape checks for feed payloads, run before anything is written. A payload
 * that fails is deterministic garbage -- retrying can never fix it -- so the
 * caller skips and counts it rather than letting it throw and wedge the
 * cursor. Deliberately shallow: only the fields ShopKeep reads, and only
 * enough to guarantee the apply code can't throw on them. Money stays a
 * string (or null); a numeric price is rejected, not coerced. `shipBy` is
 * deliberately unchecked here: mapWireOrder reads it with parseShipBy and turns
 * anything unreadable into no deadline, so a bad deadline never costs the order.
 */
export function isWireOrder(value: unknown): value is WireOrder {
  if (!isRecord(value)) return false;
  if (!isString(value.externalOrderId) || value.externalOrderId === "") return false;
  if (!isString(value.orderNumber)) return false;
  if (!isNullableString(value.financialStatus) || !isNullableString(value.fulfillmentStatus)) return false;
  if (!isNullableString(value.totalPrice) || !isNullableString(value.currency)) return false;
  if (!isParseableDate(value.orderedAt)) return false;
  if (value.cancelledAt !== null && !isParseableDate(value.cancelledAt)) return false;
  if (!Array.isArray(value.lines)) return false;

  return value.lines.every(
    (line) =>
      isRecord(line) &&
      isNullableString(line.sku) &&
      isNullableString(line.price) &&
      isNullableString(line.title) &&
      isInt4(line.quantity)
  );
}

export function isWireListing(value: unknown): value is WireListing {
  if (!isRecord(value)) return false;
  if (!isString(value.externalSku) || !isString(value.externalVariantId)) return false;
  if (!isNullableString(value.externalId) || !isNullableString(value.title)) return false;
  if (!isNullableString(value.barcode) || !isNullableString(value.status)) return false;
  return value.quantity === null || isInt4(value.quantity);
}

export function isWireListingRemoved(value: unknown): value is WireListingRemoved {
  if (!isRecord(value)) return false;
  return isString(value.externalSku) && isString(value.externalVariantId) && isParseableDate(value.removedAt);
}
