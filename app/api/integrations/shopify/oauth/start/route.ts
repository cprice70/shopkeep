import { NextRequest, NextResponse } from "next/server";
import { requireOwner } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/guard-errors";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";
import {
  buildAuthorizeUrl,
  signState,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_COOKIE_PATH,
  OAUTH_STATE_TTL_MS,
} from "@/lib/shopify-client";
import { getOtherProviderConnection } from "@/lib/order-source-exclusivity";

/**
 * GET /api/integrations/shopify/oauth/start?shopDomain=...
 * Redirects the browser to Shopify's OAuth authorization screen.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await requireOwner();
    const organizationId = user.organizationId;

    const existingShipstationConnection = await getOtherProviderConnection(organizationId, "shopify");

    if (existingShipstationConnection) {
      return NextResponse.json(
        { error: "Disconnect ShipStation before connecting Shopify." },
        { status: 400 }
      );
    }

    const shopDomain = request.nextUrl.searchParams.get("shopDomain");

    if (!shopDomain) {
      return NextResponse.json({ error: "shopDomain query parameter is required" }, { status: 400 });
    }

    const existingConnection = await db.query.shopifyConnections.findFirst({
      where: eq(shopifyConnections.organizationId, organizationId),
    });

    if (existingConnection && existingConnection.shopDomain !== shopDomain) {
      return NextResponse.json(
        { error: "This organization already has a connected Shopify store. Disconnect it first." },
        { status: 400 }
      );
    }

    const existingShopConnection = await db.query.shopifyConnections.findFirst({
      where: eq(shopifyConnections.shopDomain, shopDomain),
    });

    if (existingShopConnection && existingShopConnection.organizationId !== organizationId) {
      return NextResponse.json(
        { error: "This Shopify store is already connected to another organization." },
        { status: 400 }
      );
    }

    const clientId = process.env.SHOPIFY_CLIENT_ID;
    const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error("SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET must be set");
    }

    const backfillOrders = request.nextUrl.searchParams.get("backfillOrders") === "1";

    const redirectUri = `${request.nextUrl.origin}/api/integrations/shopify/oauth/callback`;
    const state = signState(organizationId, clientSecret, backfillOrders);
    const authorizeUrl = buildAuthorizeUrl(shopDomain, clientId, redirectUri, state);

    // The callback only accepts this state from the browser holding its nonce,
    // so a state leaked elsewhere can't be replayed.
    const response = NextResponse.redirect(authorizeUrl);
    response.cookies.set(OAUTH_STATE_COOKIE, state.split(":")[2], {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      // Lax, not strict: the callback is a top-level redirect from Shopify.
      sameSite: "lax",
      path: OAUTH_STATE_COOKIE_PATH,
      maxAge: OAUTH_STATE_TTL_MS / 1000,
    });
    return response;
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    console.error("Error starting Shopify OAuth flow:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
