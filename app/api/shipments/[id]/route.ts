import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shipments } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

/**
 * GET /api/shipments/[id]
 * Get a single shipment
 */
export async function GET(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const shipmentId = params.id;

    // Get the shipment
    const shipment = await db.query.shipments.findFirst({
      where: and(
        eq(shipments.id, shipmentId),
        eq(shipments.organizationId, organizationId)
      ),
    });

    if (!shipment) {
      return NextResponse.json(
        { error: "Shipment not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(shipment, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching shipment:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/shipments/[id]
 * Update a shipment (status, trackingNumber, shipDate, deliveryDate)
 * Body: { status?, trackingNumber?, shipDate?, deliveryDate? }
 */
const updateShipmentSchema = z.object({
  status: z.enum(["pending", "shipped", "delivered"]).optional(),
  trackingNumber: z.string().optional(),
  shipDate: z.string().datetime().optional(),
  deliveryDate: z.string().datetime().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const shipmentId = params.id;

    const body = await request.json();
    const validation = updateShipmentSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    // Check if shipment exists and belongs to the organization
    const existingShipment = await db.query.shipments.findFirst({
      where: and(
        eq(shipments.id, shipmentId),
        eq(shipments.organizationId, organizationId)
      ),
    });

    if (!existingShipment) {
      return NextResponse.json(
        { error: "Shipment not found" },
        { status: 404 }
      );
    }

    const updateData: any = {};
    if (validation.data.status !== undefined) {
      updateData.status = validation.data.status;
      // Update timestamp based on status
      if (validation.data.status === "shipped" && !existingShipment.shipDate) {
        updateData.shipDate = new Date();
      }
      if (validation.data.status === "delivered" && !existingShipment.deliveryDate) {
        updateData.deliveryDate = new Date();
      }
    }
    if (validation.data.trackingNumber !== undefined) {
      updateData.trackingNumber = validation.data.trackingNumber || null;
    }
    if (validation.data.shipDate !== undefined) {
      updateData.shipDate = validation.data.shipDate ? new Date(validation.data.shipDate) : null;
    }
    if (validation.data.deliveryDate !== undefined) {
      updateData.deliveryDate = validation.data.deliveryDate ? new Date(validation.data.deliveryDate) : null;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "No fields to update" },
        { status: 400 }
      );
    }

    updateData.updatedAt = new Date();

    // Update the shipment
    const updatedShipment = await db
      .update(shipments)
      .set(updateData)
      .where(and(eq(shipments.id, shipmentId), eq(shipments.organizationId, organizationId)))
      .returning();

    if (!updatedShipment || !updatedShipment[0]) {
      return NextResponse.json(
        { error: "Failed to update shipment" },
        { status: 500 }
      );
    }

    return NextResponse.json(updatedShipment[0], { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error updating shipment:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/shipments/[id]
 * Delete a shipment
 */
export async function DELETE(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const shipmentId = params.id;

    // Check if shipment exists and belongs to the organization
    const existingShipment = await db.query.shipments.findFirst({
      where: and(
        eq(shipments.id, shipmentId),
        eq(shipments.organizationId, organizationId)
      ),
    });

    if (!existingShipment) {
      return NextResponse.json(
        { error: "Shipment not found" },
        { status: 404 }
      );
    }

    // Delete the shipment
    await db.delete(shipments).where(and(eq(shipments.id, shipmentId), eq(shipments.organizationId, organizationId)));

    return NextResponse.json(
      { message: "Shipment deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error deleting shipment:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
