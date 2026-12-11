import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { products } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { z } from "zod";

/**
 * GET /api/products
 * List all products for the current user's organization
 * Returns products with productParts (BOM) and licenseDocs relations
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth();

    const organizationId = user.organizationId;

    // Get all products for this organization with relations
    const productsList = await db.query.products.findMany({
      where: eq(products.organizationId, organizationId),
      with: {
        productParts: {
          with: {
            part: true,
          },
        },
        productChannels: true,
        licenseDocs: true,
      },
      orderBy: (products, { desc }) => [desc(products.createdAt)],
    });

    return NextResponse.json(productsList, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching products:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/products
 * Create a new product for the current user's organization
 * Body: { name, sku, description?, category? }
 */
const createProductSchema = z.object({
  name: z.string().min(1, "Name is required"),
  sku: z.string().min(1, "SKU is required"),
  description: z.string().optional(),
  category: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth();
    const organizationId = user.organizationId;

    const body = await request.json();
    const validation = createProductSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.issues },
        { status: 400 }
      );
    }

    const { name, sku, description, category } = validation.data;

    // Check if SKU already exists for this organization
    const existingProduct = await db.query.products.findFirst({
      where: and(
        eq(products.organizationId, organizationId),
        eq(products.sku, sku)
      ),
    });

    if (existingProduct) {
      return NextResponse.json(
        { error: "A product with this SKU already exists in your organization" },
        { status: 400 }
      );
    }

    // Create the product
    const newProduct = await db
      .insert(products)
      .values({
        id: createId(),
        organizationId,
        name,
        sku,
        description,
        category,
      })
      .returning();

    if (!newProduct || !newProduct[0]) {
      return NextResponse.json(
        { error: "Failed to create product" },
        { status: 500 }
      );
    }

    return NextResponse.json(newProduct[0], { status: 201 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error creating product:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
