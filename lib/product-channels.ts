import { db } from "@/lib/db";
import { products, productChannels } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

export type Channel = "amazon" | "etsy" | "walmart" | "tiktok" | "in_person";

/**
 * Add one channel listing to every product in productIds that belongs to
 * organizationId and doesn't already have a listing for that channel.
 * A foreign productId is silently dropped; an already-listed product is
 * counted as skipped, not an error — each product is independent, so one
 * bad id never blocks the rest of the batch.
 */
export async function bulkAddProductChannel(
  organizationId: string,
  productIds: string[],
  channel: Channel,
  salePrice: string,
  qtyOnHand = 0,
  reorderThreshold = 0
): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;

  for (const productId of productIds) {
    const product = await db.query.products.findFirst({
      where: and(eq(products.id, productId), eq(products.organizationId, organizationId)),
    });

    if (!product) {
      continue;
    }

    const existingChannel = await db.query.productChannels.findFirst({
      where: and(eq(productChannels.productId, productId), eq(productChannels.channel, channel)),
    });

    if (existingChannel) {
      skipped += 1;
      continue;
    }

    await db.insert(productChannels).values({
      id: createId(),
      organizationId,
      productId,
      channel,
      salePrice,
      qtyOnHand,
      reorderThreshold,
      status: "active",
    });

    added += 1;
  }

  return { added, skipped };
}
