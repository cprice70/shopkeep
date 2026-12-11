import { db } from "@/lib/db";
import { parts, productParts, productChannels } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";

export interface Part {
  id: string;
  name: string;
  sku: string;
  qtyOnHand: number;
  reorderThreshold: number;
}

export interface LowStockChannelListing {
  channelListingId: string;
  productId: string;
  productName: string;
  productSku: string;
  channel: string;
  qtyOnHand: number;
  reorderThreshold: number;
  organizationId: string;
}

export interface BomDeduction {
  partId: string;
  partName: string;
  qtyDeducted: number;
}

/**
 * Calculate how many of each part needs to be deducted based on product quantity sold
 * Returns array of deductions for the parts needed
 */
export function calculateBomDeduction(
  qty: number,
  parts: Array<{ partId: string; qtyRequired: number }>
): BomDeduction[] {
  return parts.map((part) => ({
    partId: part.partId,
    partName: "", // Will be filled by caller if needed
    qtyDeducted: qty * part.qtyRequired,
  }));
}

/**
 * Check if a part is below its reorder threshold
 */
export function isLowStock(
  qtyOnHand: number,
  threshold: number
): boolean {
  return qtyOnHand <= threshold;
}

/**
 * Get aggregated needed materials for a set of low-stock products
 * Returns a map of part ID to total quantity needed
 */
export async function getNeededMaterials(
  lowStockProducts: string[], // Product IDs
  organizationId: string
): Promise<Map<string, number>> {
  if (lowStockProducts.length === 0) {
    return new Map();
  }

  // Get all product parts for the low stock products
  const bomEntries = await db.query.productParts.findMany({
    where: and(
      eq(productParts.organizationId, organizationId),
      // Using a filter since drizzle doesn't have inArray for this query builder
    ),
  });

  const neededMap = new Map<string, number>();

  // Filter for our products and aggregate
  bomEntries
    .filter((entry) => lowStockProducts.includes(entry.productId))
    .forEach((entry) => {
      const current = neededMap.get(entry.partId) || 0;
      neededMap.set(entry.partId, current + entry.qtyRequired);
    });

  return neededMap;
}

/**
 * Get all low stock parts for an organization
 */
export async function getLowStockParts(
  organizationId: string
): Promise<Part[]> {
  const allParts = await db.query.parts.findMany({
    where: eq(parts.organizationId, organizationId),
  });

  return allParts
    .filter((part) => isLowStock(part.qtyOnHand, part.reorderThreshold))
    .map((part) => ({
      id: part.id,
      name: part.name,
      sku: part.sku,
      qtyOnHand: part.qtyOnHand,
      reorderThreshold: part.reorderThreshold,
    }));
}

/**
 * Get all channel listings that are at or below their reorder threshold
 * for an organization. Each product can have multiple listings (one per
 * channel); each listing's stock is checked independently.
 */
export async function getLowStockProducts(
  organizationId: string
): Promise<LowStockChannelListing[]> {
  const allChannelListings = await db.query.productChannels.findMany({
    where: eq(productChannels.organizationId, organizationId),
    with: {
      product: true,
    },
  });

  return allChannelListings
    .filter((listing) => isLowStock(listing.qtyOnHand, listing.reorderThreshold))
    .map((listing) => ({
      channelListingId: listing.id,
      productId: listing.productId,
      productName: listing.product.name,
      productSku: listing.product.sku,
      channel: listing.channel,
      qtyOnHand: listing.qtyOnHand,
      reorderThreshold: listing.reorderThreshold,
      organizationId: listing.organizationId,
    }));
}
