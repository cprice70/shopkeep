import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { parts } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";
import { moneySchema } from "@/lib/money-schema";
import { validationErrorResponse } from "@/lib/validation-response";

/**
 * GET /api/parts
 * List all parts for the current user's organization
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth();

    const organizationId = user.organizationId;

    // Get all parts for this organization
    const partsList = await db.query.parts.findMany({
      where: eq(parts.organizationId, organizationId),
      orderBy: (parts, { asc }) => [asc(parts.name)],
    });

    return NextResponse.json(partsList, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching parts:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/parts
 * Create a new part for the current user's organization
 * Body: { name, sku, qtyOnHand, cost, unit?, reorderThreshold?, location? }
 */
const createPartSchema = z.object({
  name: z.string().min(1, "Name is required"),
  sku: z.string().min(1, "SKU is required"),
  qtyOnHand: z.number().int().nonnegative("Quantity must be non-negative").default(0),
  // The create form sends "" when the cost is left blank.
  cost: z.union([z.literal("").transform(() => "0"), moneySchema()]).default("0"),
  unit: z.string().default("unit"),
  reorderThreshold: z.number().int().nonnegative().default(0),
  location: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;

    const body = await request.json();
    const validation = createPartSchema.safeParse(body);

    if (!validation.success) {
      return validationErrorResponse(validation.error);
    }

    const { name, sku, qtyOnHand, cost, unit, reorderThreshold, location } = validation.data;

    // Check if SKU already exists for this organization
    const existingPart = await db.query.parts.findFirst({
      where: and(
        eq(parts.organizationId, organizationId),
        eq(parts.sku, sku)
      ),
    });

    if (existingPart) {
      return NextResponse.json(
        { error: "A part with this SKU already exists in your organization" },
        { status: 400 }
      );
    }

    // Create the part
    const newPart = await db
      .insert(parts)
      .values({
        id: createId(),
        organizationId,
        name,
        sku,
        qtyOnHand,
        cost,
        unit,
        reorderThreshold,
        location,
      })
      .returning();

    if (!newPart || !newPart[0]) {
      return NextResponse.json(
        { error: "Failed to create part" },
        { status: 500 }
      );
    }

    return NextResponse.json(newPart[0], { status: 201 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error creating part:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
