import { db } from "@/lib/db";
import { products, productChannels } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import type { ShopifyProduct } from "@/lib/shopify-client";

/**
 * Create or update a ShopKeep product (matched by SKU) and its "shopify"
 * channel listing for every variant on a Shopify product. Variants with
 * no SKU are skipped — there's no reliable match key for them.
 */
export async function syncShopifyProduct(
  organizationId: string,
  shopifyProduct: ShopifyProduct
): Promise<void> {
  for (const variant of shopifyProduct.variants) {
    if (!variant.sku) {
      console.error("Skipping Shopify variant with no SKU", { title: shopifyProduct.title });
      continue;
    }

    const existingProduct = await db.query.products.findFirst({
      where: and(eq(products.organizationId, organizationId), eq(products.sku, variant.sku)),
    });

    let productId: string;

    if (existingProduct) {
      productId = existingProduct.id;
      await db
        .update(products)
        .set({
          name: shopifyProduct.title,
          description: shopifyProduct.body_html,
          category: shopifyProduct.product_type,
          updatedAt: new Date(),
        })
        .where(eq(products.id, existingProduct.id));
    } else {
      const newProduct = await db
        .insert(products)
        .values({
          id: createId(),
          organizationId,
          name: shopifyProduct.title,
          sku: variant.sku,
          description: shopifyProduct.body_html,
          category: shopifyProduct.product_type,
        })
        .returning();

      productId = newProduct[0].id;
    }

    const existingChannel = await db.query.productChannels.findFirst({
      where: and(eq(productChannels.productId, productId), eq(productChannels.channel, "shopify")),
    });

    if (existingChannel) {
      await db
        .update(productChannels)
        .set({
          salePrice: variant.price,
          qtyOnHand: variant.inventory_quantity,
          externalProductId: String(shopifyProduct.id),
          updatedAt: new Date(),
        })
        .where(eq(productChannels.id, existingChannel.id));
    } else {
      await db.insert(productChannels).values({
        id: createId(),
        organizationId,
        productId,
        channel: "shopify",
        salePrice: variant.price,
        qtyOnHand: variant.inventory_quantity,
        reorderThreshold: 0,
        status: "active",
        externalProductId: String(shopifyProduct.id),
      });
    }
  }
}

/**
 * Remove the "shopify" channel listings created from a deleted Shopify
 * product, matched by the product id stored at sync time (the delete webhook
 * carries only the id, no variants or SKUs). The ShopKeep products
 * themselves, their other channels, shipments, and BOM are left untouched.
 */
export async function removeShopifyChannelListing(
  organizationId: string,
  shopifyProductId: number
): Promise<void> {
  await db
    .delete(productChannels)
    .where(
      and(
        eq(productChannels.organizationId, organizationId),
        eq(productChannels.channel, "shopify"),
        eq(productChannels.externalProductId, String(shopifyProductId))
      )
    );
}
