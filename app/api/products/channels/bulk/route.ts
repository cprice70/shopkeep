import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { bulkAddProductChannel } from "@/lib/product-channels";
import { z } from "zod";
import { moneySchema } from "@/lib/money-schema";
import { validationErrorResponse } from "@/lib/validation-response";

/**
 * POST /api/products/channels/bulk
 * Add one channel listing, at one shared price, to every product in
 * productIds that doesn't already have a listing on that channel.
 * Body: { productIds, channel, salePrice, qtyOnHand?, reorderThreshold? }
 */
/** Each product costs a few queries, so one request is kept to a bounded amount of work. */
const MAX_BULK_PRODUCTS = 500;

const bulkAddChannelSchema = z.object({
  productIds: z
    .array(z.string().min(1))
    .min(1, "Select at least one product.")
    .max(MAX_BULK_PRODUCTS, `Select at most ${MAX_BULK_PRODUCTS} products at a time.`),
  channel: z.enum(["amazon", "etsy", "walmart", "tiktok", "in_person"]),
  salePrice: moneySchema({ positive: true }),
  qtyOnHand: z.number().int().nonnegative().default(0),
  reorderThreshold: z.number().int().nonnegative().default(0),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth();

    const body = await request.json();
    const validation = bulkAddChannelSchema.safeParse(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error);
    }

    const { productIds, channel, salePrice, qtyOnHand, reorderThreshold } = validation.data;

    const result = await bulkAddProductChannel(
      user.organizationId,
      productIds,
      channel,
      salePrice,
      qtyOnHand,
      reorderThreshold
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error bulk-adding channel listings:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
