import { createId } from "@paralleldrive/cuid2";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { products, productChannels, syncServiceListings } from "@/drizzle/schema";
import type { SupportedChannel } from "./sync-service-map";
import type { WireListing, WireListingRemoved } from "./sync-service-types";

/**
 * "Active" means something different per channel. Etsy's reader only imports
 * live states, "active" and "sold_out"; only "active" can sell. Amazon's
 * status is the Listings Items API's summary status list, comma-joined
 * ("BUYABLE", "DISCOVERABLE", or both); an inactive or suppressed listing has
 * none (null). DISCOVERABLE alone means shoppers can find it but not buy it,
 * so only BUYABLE counts. Walmart's status is the item's publishedStatus, and
 * only PUBLISHED is live on walmart.com. Shopify reports the product's
 * status, where only ACTIVE is live. Comparing every channel's status to
 * the literal "active" would mark every Amazon and Walmart listing inactive.
 */
function isListingActive(channel: SupportedChannel, status: string | null): boolean {
  if (status === null) return false;
  if (channel === "etsy") return status === "active";
  if (channel === "walmart") return status === "PUBLISHED";
  if (channel === "shopify") return status === "ACTIVE";
  return status.split(",").includes("BUYABLE");
}

/**
 * Recomputes qty_on_hand/status/external_product_id on an existing
 * product_channels row from every non-removed sync_service_listings row for
 * this (product, channel) -- a full recompute from current stored state
 * every time, not an increment, which is what makes replaying the same
 * event page after a crash safe without a shared transaction.
 *
 * Never creates a product_channels row: sale_price and reorder_threshold
 * are merchant-owned and the feed carries neither, so the UPDATE below
 * simply matches zero rows when none exists yet.
 */
async function recomputeProductChannel(productId: string, channel: SupportedChannel): Promise<void> {
  const rows = await db.query.syncServiceListings.findMany({
    where: and(
      eq(syncServiceListings.productId, productId),
      eq(syncServiceListings.channel, channel),
      isNull(syncServiceListings.removedAt)
    ),
  });

  // SUM ignores nulls, so an FBA listing (quantity null: Amazon doesn't report
  // FBA stock through the listings API) contributes nothing to a product that
  // also has quantity-reporting listings. But a SQL SUM over only nulls is NULL,
  // not 0: when listings exist and none reports a quantity there is nothing to
  // sum, and the existing qty_on_hand -- the merchant's own number -- must not
  // be overwritten with 0. An empty `rows` is different: every listing on this
  // product/channel is gone, so it correctly recomputes to 0 rather than
  // leaving a stale nonzero quantity forever.
  const reporting = rows.filter((row) => row.quantity !== null);
  const qtyOnHand = reporting.reduce((sum, row) => sum + (row.quantity ?? 0), 0);
  const leaveQuantityAlone = rows.length > 0 && reporting.length === 0;
  const anyActive = rows.some((row) => isListingActive(channel, row.status));
  const externalProductId = rows.find((row) => row.externalId !== null)?.externalId ?? null;

  await db
    .update(productChannels)
    .set({
      ...(leaveQuantityAlone ? {} : { qtyOnHand }),
      status: anyActive ? "active" : "inactive",
      externalProductId,
      updatedAt: new Date(),
    })
    .where(and(eq(productChannels.productId, productId), eq(productChannels.channel, channel)));
}

/**
 * Upserts one sync_service_listings row (matched by organizationId + channel
 * + externalSku + externalVariantId) and recomputes the aggregate for
 * whatever product(s) it affects. SKU matching is org-scoped, same as
 * upsertNormalizedOrder's line-item matching in lib/order-sync.ts; an empty
 * SKU never matches (Etsy allows a listing with no SKU).
 */
export async function applyListingUpserted(
  organizationId: string,
  channel: SupportedChannel,
  wire: WireListing,
  now: Date
): Promise<void> {
  const existing = await db.query.syncServiceListings.findFirst({
    where: and(
      eq(syncServiceListings.organizationId, organizationId),
      eq(syncServiceListings.channel, channel),
      eq(syncServiceListings.externalSku, wire.externalSku),
      eq(syncServiceListings.externalVariantId, wire.externalVariantId)
    ),
  });

  let productId: string | null = null;
  if (wire.externalSku) {
    const matchedProduct = await db.query.products.findFirst({
      where: and(eq(products.organizationId, organizationId), eq(products.sku, wire.externalSku)),
    });
    productId = matchedProduct?.id ?? null;
  }

  const values = {
    externalId: wire.externalId,
    title: wire.title,
    barcode: wire.barcode,
    quantity: wire.quantity,
    status: wire.status,
    productId,
    lastSeenAt: now,
    removedAt: null,
  };

  if (existing) {
    await db.update(syncServiceListings).set(values).where(eq(syncServiceListings.id, existing.id));
  } else {
    await db.insert(syncServiceListings).values({
      id: createId(),
      organizationId,
      channel,
      externalSku: wire.externalSku,
      externalVariantId: wire.externalVariantId,
      ...values,
    });
  }

  // A SKU edit on the marketplace side can move a listing from one product
  // to another (or to no product); recompute both the old and new product
  // so neither is left with a stale aggregate.
  const affected = new Set<string>();
  if (existing?.productId && existing.productId !== productId) affected.add(existing.productId);
  if (productId) affected.add(productId);
  for (const id of affected) await recomputeProductChannel(id, channel);
}

/**
 * Marks a listing removed and recomputes its product's aggregate.
 * A removal for a listing this organization never saw is a no-op, not an
 * error -- the feed and this mirror can legitimately be out of sync briefly
 * around a subscription's first pull.
 */
export async function applyListingRemoved(
  organizationId: string,
  channel: SupportedChannel,
  payload: WireListingRemoved
): Promise<void> {
  const existing = await db.query.syncServiceListings.findFirst({
    where: and(
      eq(syncServiceListings.organizationId, organizationId),
      eq(syncServiceListings.channel, channel),
      eq(syncServiceListings.externalSku, payload.externalSku),
      eq(syncServiceListings.externalVariantId, payload.externalVariantId)
    ),
  });
  if (!existing) return;

  await db
    .update(syncServiceListings)
    .set({ removedAt: new Date(payload.removedAt) })
    .where(eq(syncServiceListings.id, existing.id));

  if (existing.productId) await recomputeProductChannel(existing.productId, channel);
}
