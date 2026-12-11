import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { orders } from "@/drizzle/schema";
import { eq } from "drizzle-orm";

/**
 * GET /api/orders
 * List all synced orders for the current user's organization
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth();

    const ordersList = await db.query.orders.findMany({
      where: eq(orders.organizationId, user.organizationId),
      orderBy: (orders, { desc }) => [desc(orders.orderedAt)],
    });

    return NextResponse.json(ordersList, { status: 200 });
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error fetching orders:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
