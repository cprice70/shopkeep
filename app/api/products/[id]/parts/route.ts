import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { productParts, products, parts } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";

/**
 * POST /api/products/[id]/parts
 * Add a part to a product's BOM
 * Body: { partId, qtyRequired }
 */
const addPartSchema = z.object({
  partId: z.string().min(1, "Part ID is required"),
  qtyRequired: z.number().int().positive("Quantity must be positive"),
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
    const validation = addPartSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    const { partId, qtyRequired } = validation.data;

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

    // Verify part exists and belongs to organization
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

    // Check if part is already in product BOM
    const existingProductPart = await db.query.productParts.findFirst({
      where: and(
        eq(productParts.productId, productId),
        eq(productParts.partId, partId)
      ),
    });

    if (existingProductPart) {
      return NextResponse.json(
        { error: "This part is already in the product BOM. Use PATCH to update quantity." },
        { status: 400 }
      );
    }

    // Add part to BOM
    const newProductPart = await db
      .insert(productParts)
      .values({
        id: createId(),
        organizationId,
        productId,
        partId,
        qtyRequired,
      })
      .returning();

    if (!newProductPart || !newProductPart[0]) {
      return NextResponse.json(
        { error: "Failed to add part to BOM" },
        { status: 500 }
      );
    }

    return NextResponse.json(newProductPart[0], { status: 201 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error adding part to BOM:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/products/[id]/parts/[partId]
 * Update quantity of a part in product BOM
 * Body: { qtyRequired }
 */
const updatePartQuantitySchema = z.object({
  qtyRequired: z.number().int().positive("Quantity must be positive"),
});

export async function PATCH(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;

    const body = await request.json();
    const validation = updatePartQuantitySchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    const { qtyRequired } = validation.data;
    const partId = request.nextUrl.searchParams.get("partId");

    if (!partId) {
      return NextResponse.json(
        { error: "Part ID is required as query parameter" },
        { status: 400 }
      );
    }

    // Verify product exists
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

    // Get the product part entry
    const productPart = await db.query.productParts.findFirst({
      where: and(
        eq(productParts.productId, productId),
        eq(productParts.partId, partId),
        eq(productParts.organizationId, organizationId)
      ),
    });

    if (!productPart) {
      return NextResponse.json(
        { error: "Part not found in product BOM" },
        { status: 404 }
      );
    }

    // Update the product part
    const updatedProductPart = await db
      .update(productParts)
      .set({
        qtyRequired,
        updatedAt: new Date(),
      })
      .where(eq(productParts.id, productPart.id))
      .returning();

    if (!updatedProductPart || !updatedProductPart[0]) {
      return NextResponse.json(
        { error: "Failed to update part quantity" },
        { status: 500 }
      );
    }

    return NextResponse.json(updatedProductPart[0], { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error updating part quantity:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/products/[id]/parts/[partId]
 * Remove a part from product BOM
 */
export async function DELETE(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;
    const partId = request.nextUrl.searchParams.get("partId");

    if (!partId) {
      return NextResponse.json(
        { error: "Part ID is required as query parameter" },
        { status: 400 }
      );
    }

    // Verify product exists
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

    // Get the product part entry
    const productPart = await db.query.productParts.findFirst({
      where: and(
        eq(productParts.productId, productId),
        eq(productParts.partId, partId),
        eq(productParts.organizationId, organizationId)
      ),
    });

    if (!productPart) {
      return NextResponse.json(
        { error: "Part not found in product BOM" },
        { status: 404 }
      );
    }

    // Delete the product part
    await db
      .delete(productParts)
      .where(eq(productParts.id, productPart.id));

    return NextResponse.json(
      { message: "Part removed from BOM successfully" },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error removing part from BOM:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
