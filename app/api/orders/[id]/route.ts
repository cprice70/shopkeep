import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { orders } from "@/drizzle/schema";
import { eq, and } from "drizzle-orm";

/**
 * GET /api/orders/[id]
 * Get a single order with its line items for the current user's organization
 */
export async function GET(
  request: NextRequest,
  { params }: any
) {
  try {
    const user = await requireAuth();
    const orderId = params.id;

    const order = await db.query.orders.findFirst({
      where: and(
        eq(orders.id, orderId),
        eq(orders.organizationId, user.organizationId)
      ),
      with: {
        lineItems: {
          with: {
            product: true,
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json(
        { error: "Order not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(order, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching order:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
