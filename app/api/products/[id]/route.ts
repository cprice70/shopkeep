import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { products } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

/**
 * GET /api/products/[id]
 * Get a single product with all relations
 */
export async function GET(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;

    // Get the product with relations
    const product = await db.query.products.findFirst({
      where: and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId)
      ),
      with: {
        productParts: {
          with: {
            part: true,
          },
        },
        productChannels: true,
        licenseDocs: true,
      },
    });

    if (!product) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(product, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching product:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/products/[id]
 * Update a product
 * Body: { name?, description?, category? }
 */
const updateProductSchema = z.object({
  name: z.string().min(1, "Name must not be empty").optional(),
  description: z.string().optional(),
  category: z.string().optional(),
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
    const validation = updateProductSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    // Check if product exists and belongs to the organization
    const existingProduct = await db.query.products.findFirst({
      where: and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId)
      ),
    });

    if (!existingProduct) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    const updateData: any = {};
    if (validation.data.name !== undefined) {
      updateData.name = validation.data.name;
    }
    if (validation.data.description !== undefined) {
      updateData.description = validation.data.description;
    }
    if (validation.data.category !== undefined) {
      updateData.category = validation.data.category;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "No fields to update" },
        { status: 400 }
      );
    }

    updateData.updatedAt = new Date();

    // Update the product
    const updatedProduct = await db
      .update(products)
      .set(updateData)
      .where(and(eq(products.id, productId), eq(products.organizationId, organizationId)))
      .returning();

    if (!updatedProduct || !updatedProduct[0]) {
      return NextResponse.json(
        { error: "Failed to update product" },
        { status: 500 }
      );
    }

    return NextResponse.json(updatedProduct[0], { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error updating product:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/products/[id]
 * Delete a product
 */
export async function DELETE(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;
    const productId = params.id;

    // Check if product exists and belongs to the organization
    const existingProduct = await db.query.products.findFirst({
      where: and(
        eq(products.id, productId),
        eq(products.organizationId, organizationId)
      ),
    });

    if (!existingProduct) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    // Delete the product
    await db.delete(products).where(and(eq(products.id, productId), eq(products.organizationId, organizationId)));

    return NextResponse.json(
      { message: "Product deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error deleting product:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
