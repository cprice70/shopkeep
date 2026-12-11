import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { parts } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { moneySchema } from "@/lib/money-schema";
import { validationErrorResponse } from "@/lib/validation-response";

/**
 * GET /api/parts/[id]
 * Get a single part
 */
export async function GET(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const partId = params.id;

    // Get the part
    const part = await db.query.parts.findFirst({
      where: and(
        eq(parts.id, partId),
        eq(parts.organizationId, organizationId)
      ),
    });

    if (!part) {
      return NextResponse.json(
        { error: "Part not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(part, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching part:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/parts/[id]
 * Update a part (qtyOnHand, cost, name, reorderThreshold, location, unit)
 * Body: { name?, qtyOnHand?, cost?, unit?, reorderThreshold?, location? }
 */
const updatePartSchema = z.object({
  name: z.string().min(1, "Name must not be empty").optional(),
  qtyOnHand: z.number().int().nonnegative("Quantity must be non-negative").optional(),
  cost: moneySchema().optional(),
  unit: z.string().optional(),
  reorderThreshold: z.number().int().nonnegative().optional(),
  location: z.string().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const partId = params.id;

    const body = await request.json();
    const validation = updatePartSchema.safeParse(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error);
    }

    // Check if part exists and belongs to the organization
    const existingPart = await db.query.parts.findFirst({
      where: and(
        eq(parts.id, partId),
        eq(parts.organizationId, organizationId)
      ),
    });

    if (!existingPart) {
      return NextResponse.json(
        { error: "Part not found" },
        { status: 404 }
      );
    }

    const updateData: any = {};
    if (validation.data.name !== undefined) {
      updateData.name = validation.data.name;
    }
    if (validation.data.qtyOnHand !== undefined) {
      updateData.qtyOnHand = validation.data.qtyOnHand;
    }
    if (validation.data.cost !== undefined) {
      updateData.cost = String(validation.data.cost);
    }
    if (validation.data.unit !== undefined) {
      updateData.unit = validation.data.unit;
    }
    if (validation.data.reorderThreshold !== undefined) {
      updateData.reorderThreshold = validation.data.reorderThreshold;
    }
    if (validation.data.location !== undefined) {
      updateData.location = validation.data.location;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "No fields to update" },
        { status: 400 }
      );
    }

    updateData.updatedAt = new Date();

    // Update the part
    const updatedPart = await db
      .update(parts)
      .set(updateData)
      .where(and(eq(parts.id, partId), eq(parts.organizationId, organizationId)))
      .returning();

    if (!updatedPart || !updatedPart[0]) {
      return NextResponse.json(
        { error: "Failed to update part" },
        { status: 500 }
      );
    }

    return NextResponse.json(updatedPart[0], { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error updating part:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/parts/[id]
 * Delete a part
 */
export async function DELETE(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const partId = params.id;

    // Check if part exists and belongs to the organization
    const existingPart = await db.query.parts.findFirst({
      where: and(
        eq(parts.id, partId),
        eq(parts.organizationId, organizationId)
      ),
    });

    if (!existingPart) {
      return NextResponse.json(
        { error: "Part not found" },
        { status: 404 }
      );
    }

    // Delete the part
    await db.delete(parts).where(and(eq(parts.id, partId), eq(parts.organizationId, organizationId)));

    return NextResponse.json(
      { message: "Part deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error deleting part:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
