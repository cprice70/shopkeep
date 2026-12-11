import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shipments, products } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";

/**
 * GET /api/shipments
 * List all shipments for the current user's organization
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth();

    const organizationId = user.organizationId;

    // Get all shipments for this organization
    const shipmentsList = await db.query.shipments.findMany({
      where: eq(shipments.organizationId, organizationId),
      orderBy: (shipments, { desc }) => [desc(shipments.createdAt)],
    });

    return NextResponse.json(shipmentsList, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching shipments:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/shipments
 * Create a new shipment for the current user's organization
 * Body: { productId, qty, channel, trackingNumber?, status?, shipDate?, deliveryDate? }
 */
const createShipmentSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  qty: z.number().int().positive("Quantity must be positive"),
  channel: z.enum(["amazon", "etsy", "walmart", "tiktok", "in_person"]),
  trackingNumber: z.string().optional(),
  status: z.enum(["pending", "shipped", "delivered"]).default("pending"),
  shipDate: z.string().datetime().optional(),
  deliveryDate: z.string().datetime().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;

    const body = await request.json();
    const validation = createShipmentSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    const { productId, qty, channel, trackingNumber, status, shipDate, deliveryDate } = validation.data;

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

    // Check if a shipment already exists for this product on this channel
    const existingShipment = await db.query.shipments.findFirst({
      where: and(
        eq(shipments.organizationId, organizationId),
        eq(shipments.productId, productId),
        eq(shipments.channel, channel)
      ),
    });

    if (existingShipment) {
      return NextResponse.json(
        { error: "A shipment for this product on this channel already exists in your organization" },
        { status: 400 }
      );
    }

    // Create the shipment
    const newShipment = await db
      .insert(shipments)
      .values({
        id: createId(),
        organizationId,
        productId,
        qty,
        channel,
        trackingNumber: trackingNumber || null,
        status,
        shipDate: shipDate ? new Date(shipDate) : null,
        deliveryDate: deliveryDate ? new Date(deliveryDate) : null,
      })
      .returning();

    if (!newShipment || !newShipment[0]) {
      return NextResponse.json(
        { error: "Failed to create shipment" },
        { status: 500 }
      );
    }

    return NextResponse.json(newShipment[0], { status: 201 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error creating shipment:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
