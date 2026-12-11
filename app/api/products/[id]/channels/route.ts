import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { productChannels, products } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";
import { moneySchema } from "@/lib/money-schema";
import { validationErrorResponse } from "@/lib/validation-response";

/**
 * POST /api/products/[id]/channels
 * Add a channel listing to a product
 * Body: { channel, salePrice, qtyOnHand?, reorderThreshold?, status? }
 */
const addChannelSchema = z.object({
  channel: z.enum(["amazon", "etsy", "walmart", "tiktok", "in_person"]),
  salePrice: moneySchema({ positive: true }),
  qtyOnHand: z.number().int().nonnegative().default(0),
  reorderThreshold: z.number().int().nonnegative().default(0),
  status: z.string().default("active"),
});

export async function POST(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;

    const body = await request.json();
    const validation = addChannelSchema.safeParse(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error);
    }

    const { channel, salePrice, qtyOnHand, reorderThreshold, status } = validation.data;

    // Verify product exists and belongs to organization
    const product = await db.query.products.findFirst({
      where: and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId)
      ),
    });

    if (!product) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    // Check if this channel is already listed for the product
    const existingChannel = await db.query.productChannels.findFirst({
      where: and(
        eq(productChannels.productId, productId),
        eq(productChannels.channel, channel)
      ),
    });

    if (existingChannel) {
      return NextResponse.json(
        { error: "This product is already listed on this channel. Use PATCH to update it." },
        { status: 400 }
      );
    }

    // Add the channel listing
    const newChannel = await db
      .insert(productChannels)
      .values({
        id: createId(),
        organizationId,
        productId,
        channel,
        salePrice,
        qtyOnHand,
        reorderThreshold,
        status,
      })
      .returning();

    if (!newChannel || !newChannel[0]) {
      return NextResponse.json(
        { error: "Failed to add channel listing" },
        { status: 500 }
      );
    }

    return NextResponse.json(newChannel[0], { status: 201 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error adding channel listing:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/products/[id]/channels?channelId=...
 * Update a channel listing's price, stock, reorder threshold, sales, or status
 * Body: { salePrice?, qtyOnHand?, reorderThreshold?, totalSales?, status? }
 */
const updateChannelSchema = z.object({
  salePrice: moneySchema({ positive: true }).optional(),
  qtyOnHand: z.number().int().nonnegative().optional(),
  reorderThreshold: z.number().int().nonnegative().optional(),
  totalSales: z.number().int().nonnegative().optional(),
  status: z.string().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;
    const channelId = request.nextUrl.searchParams.get("channelId");

    if (!channelId) {
      return NextResponse.json(
        { error: "Channel ID is required as query parameter" },
        { status: 400 }
      );
    }

    const body = await request.json();
    const validation = updateChannelSchema.safeParse(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error);
    }

    // Verify the channel listing exists for this product/org
    const existingChannel = await db.query.productChannels.findFirst({
      where: and(
        eq(productChannels.id, channelId),
        eq(productChannels.productId, productId),
        eq(productChannels.organizationId, organizationId)
      ),
    });

    if (!existingChannel) {
      return NextResponse.json(
        { error: "Channel listing not found" },
        { status: 404 }
      );
    }

    const updateData: any = {};
    if (validation.data.salePrice !== undefined) {
      updateData.salePrice = String(validation.data.salePrice);
    }
    if (validation.data.qtyOnHand !== undefined) {
      updateData.qtyOnHand = validation.data.qtyOnHand;
    }
    if (validation.data.reorderThreshold !== undefined) {
      updateData.reorderThreshold = validation.data.reorderThreshold;
    }
    if (validation.data.totalSales !== undefined) {
      updateData.totalSales = validation.data.totalSales;
    }
    if (validation.data.status !== undefined) {
      updateData.status = validation.data.status;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "No fields to update" },
        { status: 400 }
      );
    }

    updateData.updatedAt = new Date();

    const updatedChannel = await db
      .update(productChannels)
      .set(updateData)
      .where(eq(productChannels.id, channelId))
      .returning();

    if (!updatedChannel || !updatedChannel[0]) {
      return NextResponse.json(
        { error: "Failed to update channel listing" },
        { status: 500 }
      );
    }

    return NextResponse.json(updatedChannel[0], { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error updating channel listing:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/products/[id]/channels?channelId=...
 * Remove a channel listing from a product
 */
export async function DELETE(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;
    const channelId = request.nextUrl.searchParams.get("channelId");

    if (!channelId) {
      return NextResponse.json(
        { error: "Channel ID is required as query parameter" },
        { status: 400 }
      );
    }

    const existingChannel = await db.query.productChannels.findFirst({
      where: and(
        eq(productChannels.id, channelId),
        eq(productChannels.productId, productId),
        eq(productChannels.organizationId, organizationId)
      ),
    });

    if (!existingChannel) {
      return NextResponse.json(
        { error: "Channel listing not found" },
        { status: 404 }
      );
    }

    await db.delete(productChannels).where(eq(productChannels.id, channelId));

    return NextResponse.json(
      { message: "Channel listing removed successfully" },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error removing channel listing:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
