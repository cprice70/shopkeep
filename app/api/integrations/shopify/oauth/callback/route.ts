import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq, and, ne } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import {
  verifyOAuthCallbackHmac,
  verifyState,
  oauthStateMatchesCookie,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_COOKIE_PATH,
  exchangeOAuthCode,
  registerShopifyWebhooks,
  fetchAllShopifyProducts,
  fetchShopifyOrdersSince,
  ORDER_SYNC_START_DATE,
  type VerifiedState,
} from "@/lib/shopify-client";
import { syncShopifyProduct } from "@/lib/shopify-sync";
import { syncShopifyOrder } from "@/lib/shopify-orders-sync";
import { getOtherProviderConnection } from "@/lib/order-source-exclusivity";
import { encryptedTokenColumns } from "@/lib/shopify-access-token";

/**
 * GET /api/integrations/shopify/oauth/callback
 * Shopify redirects here after the merchant approves the install.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const shopDomain = searchParams.get("shop");
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.error("SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET must be set");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }

  if (!shopDomain || !code || !state) {
    return NextResponse.json({ error: "Missing required OAuth callback parameters" }, { status: 400 });
  }

  if (!verifyOAuthCallbackHmac(searchParams, clientSecret)) {
    return NextResponse.json({ error: "Invalid callback signature" }, { status: 400 });
  }

  const verifiedState = verifyState(state, clientSecret);

  // A merchant reaches this by taking too long on Shopify's approval screen or
  // by starting the flow twice, so send them somewhere they can try again.
  if (
    !verifiedState ||
    !oauthStateMatchesCookie(verifiedState.nonce, request.cookies.get(OAUTH_STATE_COOKIE)?.value)
  ) {
    return NextResponse.redirect(`${request.nextUrl.origin}/dashboard/settings?shopifyError=1`);
  }

  const response = await completeInstall(request, shopDomain, code, clientId, clientSecret, verifiedState);
  // One use only: a second callback with the same state must start over.
  response.cookies.set(OAUTH_STATE_COOKIE, "", { path: OAUTH_STATE_COOKIE_PATH, maxAge: 0 });
  return response;
}

async function completeInstall(
  request: NextRequest,
  shopDomain: string,
  code: string,
  clientId: string,
  clientSecret: string,
  { organizationId, backfillOrders }: VerifiedState
): Promise<NextResponse> {
  try {
    // Defense-in-depth: oauth/start already rejects this, but a stale
    // browser tab can hold a still-valid signed state from before
    // ShipStation was connected and bypass that check. Never let both
    // providers end up connected for the same organization.
    const existingShipstationConnection = await getOtherProviderConnection(organizationId, "shopify");

    if (existingShipstationConnection) {
      return NextResponse.redirect(`${request.nextUrl.origin}/dashboard/settings?shopifyError=1`);
    }

    const existingOrgConnection = await db.query.shopifyConnections.findFirst({
      where: eq(shopifyConnections.organizationId, organizationId),
    });

    if (existingOrgConnection && existingOrgConnection.shopDomain !== shopDomain) {
      return NextResponse.json(
        { error: "This organization already has a connected Shopify store. Disconnect it first." },
        { status: 400 }
      );
    }

    const existingShopConnection = await db.query.shopifyConnections.findFirst({
      where: and(
        eq(shopifyConnections.shopDomain, shopDomain),
        ne(shopifyConnections.organizationId, organizationId)
      ),
    });

    if (existingShopConnection) {
      return NextResponse.json(
        { error: "This Shopify store is already connected to another organization." },
        { status: 400 }
      );
    }

    const tokenSet = await exchangeOAuthCode(shopDomain, clientId, clientSecret, code);
    // Encrypt before registering webhooks, so a missing or malformed
    // CREDENTIALS_ENCRYPTION_KEY fails here instead of after the store has
    // subscriptions pointing at a connection that was never saved.
    const tokenColumns = encryptedTokenColumns(tokenSet);
    // Valid for 60 minutes, which covers this request's own sync calls.
    const accessToken = tokenSet.accessToken;

    const callbackBaseUrl = request.nextUrl.origin;
    await registerShopifyWebhooks(shopDomain, accessToken, callbackBaseUrl);

    let connectionId: string;
    let shouldBackfillOrders: boolean;

    if (existingOrgConnection) {
      connectionId = existingOrgConnection.id;
      shouldBackfillOrders = backfillOrders && !existingOrgConnection.ordersBackfilledAt;
      await db
        .update(shopifyConnections)
        .set({ ...tokenColumns, shopDomain, ordersScopeGranted: true })
        .where(eq(shopifyConnections.id, existingOrgConnection.id));
    } else {
      const newConnection = await db
        .insert(shopifyConnections)
        .values({
          id: createId(),
          organizationId,
          shopDomain,
          ...tokenColumns,
          ordersScopeGranted: true,
        })
        .returning();

      connectionId = newConnection[0].id;
      shouldBackfillOrders = backfillOrders;
    }

    const shopifyProducts = await fetchAllShopifyProducts(shopDomain, accessToken);

    for (const shopifyProduct of shopifyProducts) {
      await syncShopifyProduct(organizationId, shopifyProduct);
    }

    if (shouldBackfillOrders) {
      const shopifyOrders = await fetchShopifyOrdersSince(shopDomain, accessToken, ORDER_SYNC_START_DATE);

      for (const shopifyOrder of shopifyOrders) {
        await syncShopifyOrder(organizationId, shopifyOrder);
      }

      await db
        .update(shopifyConnections)
        .set({ ordersBackfilledAt: new Date() })
        .where(eq(shopifyConnections.id, connectionId));
    }

    // Only reset the order-sync watermark when this request itself covered
    // orders (a backfill) or there was never one to begin with. Otherwise
    // — reconnecting after a gap where access needed reauthorization —
    // keep the existing watermark so the next cron run reconciles orders
    // updated during the gap instead of skipping straight to now.
    const shouldResetOrderWatermark = shouldBackfillOrders || !existingOrgConnection?.lastOrderSyncedAt;

    await db
      .update(shopifyConnections)
      .set({
        lastSyncedAt: new Date(),
        ...(shouldResetOrderWatermark ? { lastOrderSyncedAt: new Date() } : {}),
      })
      .where(eq(shopifyConnections.id, connectionId));

    return NextResponse.redirect(`${request.nextUrl.origin}/dashboard/settings`);
  } catch (error) {
    console.error("Error completing Shopify OAuth flow:", error instanceof Error ? error.message : String(error));
    return NextResponse.redirect(`${request.nextUrl.origin}/dashboard/settings?shopifyError=1`);
  }
}
