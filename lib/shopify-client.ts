import crypto from "crypto";

export interface ShopifyVariant {
  sku: string | null;
  price: string;
  inventory_quantity: number;
}

export interface ShopifyProduct {
  id: number;
  title: string;
  body_html: string | null;
  product_type: string | null;
  variants: ShopifyVariant[];
}

/** Body of a products/delete webhook — Shopify sends only the product id. */
export interface ShopifyProductDeletePayload {
  id: number;
}

export interface ShopifyOrderLineItem {
  sku: string | null;
  quantity: number;
  price: string;
  title: string;
}

export interface ShopifyOrder {
  id: number;
  order_number: number;
  financial_status: string | null;
  fulfillment_status: string | null;
  total_price: string;
  currency: string;
  created_at: string;
  cancelled_at: string | null;
  source_name: string | null;
  tags: string;
  line_items: ShopifyOrderLineItem[];
}

/**
 * Orders before this date predate this store becoming the system of
 * record for order history — see 2026-07-26-shopify-order-sync-design.md.
 */
export const ORDER_SYNC_START_DATE = "2026-07-02T00:00:00Z";

export const SHOPIFY_API_VERSION = "2026-07";
const MAX_GRAPHQL_ATTEMPTS = 5;

interface GraphqlError {
  message: string;
  extensions?: { code?: string };
}

interface GraphqlCost {
  requestedQueryCost: number;
  throttleStatus: { currentlyAvailable: number; restoreRate: number };
}

interface GraphqlResponseBody<TData> {
  data?: TData;
  errors?: GraphqlError[];
  extensions?: { cost?: GraphqlCost };
}

interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

interface UserError {
  field: string[] | null;
  message: string;
}

/**
 * Thrown when the Admin API rejects the access token (HTTP 401): the token
 * expired or was retired early, so callers can refresh and retry once.
 */
export class ShopifyUnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopifyUnauthorizedError";
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * How long to wait before retrying a THROTTLED query: long enough for the
 * cost bucket to refill to the query's requested cost.
 */
function throttleRetryDelayMs(cost: GraphqlCost | undefined): number {
  if (!cost) return 1000;

  const deficit = cost.requestedQueryCost - cost.throttleStatus.currentlyAvailable;
  return Math.max(1, Math.ceil(deficit / cost.throttleStatus.restoreRate)) * 1000;
}

/**
 * Run a GraphQL Admin API query or mutation. Retries (up to
 * MAX_GRAPHQL_ATTEMPTS total) on HTTP 429 and on GraphQL THROTTLED errors,
 * which Shopify returns with a 200 status when the cost bucket is empty.
 */
export async function shopifyGraphql<TData>(
  shopDomain: string,
  accessToken: string,
  query: string,
  variables: Record<string, unknown> = {}
): Promise<TData> {
  for (let attempt = 1; ; attempt++) {
    const canRetry = attempt < MAX_GRAPHQL_ATTEMPTS;
    const response = await fetch(`https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });

    if (response.status === 429 && canRetry) {
      const retryAfterSeconds = Number(response.headers.get("retry-after")) || 1;
      await sleep(retryAfterSeconds * 1000);
      continue;
    }

    if (!response.ok) {
      const body = await response.text();
      const message = `Shopify GraphQL request failed: ${response.status} ${body}`;
      throw response.status === 401 ? new ShopifyUnauthorizedError(message) : new Error(message);
    }

    const body: GraphqlResponseBody<TData> = await response.json();

    if (body.errors && body.errors.length > 0) {
      const throttled = body.errors.some((error) => error.extensions?.code === "THROTTLED");

      if (throttled && canRetry) {
        await sleep(throttleRetryDelayMs(body.extensions?.cost));
        continue;
      }

      throw new Error(`Shopify GraphQL error: ${body.errors.map((error) => error.message).join("; ")}`);
    }

    return body.data as TData;
  }
}

const WEBHOOK_TOPICS = [
  "products/create",
  "products/update",
  "products/delete",
  "orders/create",
  "orders/updated",
  "orders/cancelled",
] as const;

const WEBHOOK_CALLBACK_PATH = "/api/webhooks/shopify";

const WEBHOOK_SUBSCRIPTION_CREATE_MUTATION = `
  mutation ShopKeepWebhookSubscriptionCreate(
    $topic: WebhookSubscriptionTopic!
    $webhookSubscription: WebhookSubscriptionInput!
  ) {
    webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
      webhookSubscription { id }
      userErrors { field message }
    }
  }
`;

const WEBHOOK_SUBSCRIPTIONS_QUERY = `
  query ShopKeepWebhookSubscriptions($cursor: String) {
    webhookSubscriptions(first: 100, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { id uri }
    }
  }
`;

const WEBHOOK_SUBSCRIPTION_DELETE_MUTATION = `
  mutation ShopKeepWebhookSubscriptionDelete($id: ID!) {
    webhookSubscriptionDelete(id: $id) {
      deletedWebhookSubscriptionId
      userErrors { field message }
    }
  }
`;

interface WebhookSubscriptionCreateData {
  webhookSubscriptionCreate: { userErrors: UserError[] };
}

interface WebhookSubscriptionsData {
  webhookSubscriptions: { pageInfo: PageInfo; nodes: Array<{ id: string; uri: string }> };
}

interface WebhookSubscriptionDeleteData {
  webhookSubscriptionDelete: { userErrors: UserError[] };
}

/** "orders/updated" -> "ORDERS_UPDATED" (WebhookSubscriptionTopic enum). */
function toWebhookSubscriptionTopic(topic: (typeof WEBHOOK_TOPICS)[number]): string {
  return topic.toUpperCase().replace("/", "_");
}

/**
 * Register product and order webhooks pointing at this app's webhook
 * receiver.
 */
export async function registerShopifyWebhooks(
  shopDomain: string,
  accessToken: string,
  callbackBaseUrl: string
): Promise<void> {
  for (const topic of WEBHOOK_TOPICS) {
    const data = await shopifyGraphql<WebhookSubscriptionCreateData>(
      shopDomain,
      accessToken,
      WEBHOOK_SUBSCRIPTION_CREATE_MUTATION,
      {
        topic: toWebhookSubscriptionTopic(topic),
        webhookSubscription: { uri: `${callbackBaseUrl}${WEBHOOK_CALLBACK_PATH}`, format: "JSON" },
      }
    );

    const { userErrors } = data.webhookSubscriptionCreate;

    if (userErrors.length === 0) continue;

    // Already registered for this topic+address (e.g. reconnecting an
    // already-connected store) — not an error, skip it.
    if (userErrors.every((userError) => /already been taken/i.test(userError.message))) continue;

    throw new Error(
      `Failed to register ${topic} webhook: ${userErrors.map((userError) => userError.message).join("; ")}`
    );
  }
}

/**
 * Remove any webhooks this app previously registered on the store,
 * including ones created through the REST API before the GraphQL migration.
 */
export async function unregisterShopifyWebhooks(
  shopDomain: string,
  accessToken: string
): Promise<void> {
  const subscriptionIds: string[] = [];
  let cursor: string | null = null;

  do {
    const data: WebhookSubscriptionsData = await shopifyGraphql<WebhookSubscriptionsData>(
      shopDomain,
      accessToken,
      WEBHOOK_SUBSCRIPTIONS_QUERY,
      { cursor }
    );

    for (const subscription of data.webhookSubscriptions.nodes) {
      if (subscription.uri.endsWith(WEBHOOK_CALLBACK_PATH)) {
        subscriptionIds.push(subscription.id);
      }
    }

    const { pageInfo } = data.webhookSubscriptions;
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);

  for (const id of subscriptionIds) {
    const data = await shopifyGraphql<WebhookSubscriptionDeleteData>(
      shopDomain,
      accessToken,
      WEBHOOK_SUBSCRIPTION_DELETE_MUTATION,
      { id }
    );

    if (data.webhookSubscriptionDelete.userErrors.length > 0) {
      console.error("Failed to delete Shopify webhook subscription", {
        id,
        userErrors: data.webhookSubscriptionDelete.userErrors,
      });
    }
  }
}

const PRODUCT_VARIANTS_QUERY = `
  query ShopKeepProductVariants($cursor: String) {
    productVariants(first: 250, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        sku
        price
        inventoryQuantity
        product { id legacyResourceId title descriptionHtml productType }
      }
    }
  }
`;

interface ProductVariantsData {
  productVariants: {
    pageInfo: PageInfo;
    nodes: Array<{
      sku: string | null;
      price: string;
      inventoryQuantity: number | null;
      product: {
        id: string;
        legacyResourceId: string;
        title: string;
        descriptionHtml: string;
        productType: string;
      };
    }>;
  };
}

/**
 * Fetch every product in the store. Queries variants flat (each carrying
 * its parent product's fields) rather than products with nested variants,
 * so one cursor loop covers products with any number of variants while
 * staying under the 1,000-point single-query cost limit.
 */
export async function fetchAllShopifyProducts(
  shopDomain: string,
  accessToken: string
): Promise<ShopifyProduct[]> {
  const productsById = new Map<string, ShopifyProduct>();
  let cursor: string | null = null;

  do {
    const data: ProductVariantsData = await shopifyGraphql<ProductVariantsData>(
      shopDomain,
      accessToken,
      PRODUCT_VARIANTS_QUERY,
      { cursor }
    );

    for (const variant of data.productVariants.nodes) {
      let product = productsById.get(variant.product.id);

      if (!product) {
        product = {
          // Numeric legacyResourceId, not the GID, to match webhook payload ids
          id: Number(variant.product.legacyResourceId),
          title: variant.product.title,
          body_html: variant.product.descriptionHtml,
          product_type: variant.product.productType,
          variants: [],
        };
        productsById.set(variant.product.id, product);
      }

      product.variants.push({
        sku: variant.sku,
        price: variant.price,
        inventory_quantity: variant.inventoryQuantity ?? 0,
      });
    }

    const { pageInfo } = data.productVariants;
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);

  return [...productsById.values()];
}

const ORDER_LINE_ITEM_FIELDS = `
  sku
  quantity
  title
  originalUnitPriceSet { shopMoney { amount } }
`;

const ORDERS_QUERY = `
  query ShopKeepOrders($cursor: String, $query: String!) {
    orders(first: 40, after: $cursor, query: $query, sortKey: CREATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        legacyResourceId
        number
        displayFinancialStatus
        displayFulfillmentStatus
        totalPriceSet { shopMoney { amount currencyCode } }
        createdAt
        cancelledAt
        sourceName
        tags
        lineItems(first: 5) {
          pageInfo { hasNextPage endCursor }
          nodes { ${ORDER_LINE_ITEM_FIELDS} }
        }
      }
    }
  }
`;

const ORDER_LINE_ITEMS_QUERY = `
  query ShopKeepOrderLineItems($id: ID!, $cursor: String) {
    order(id: $id) {
      lineItems(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { ${ORDER_LINE_ITEM_FIELDS} }
      }
    }
  }
`;

interface OrderLineItemNode {
  sku: string | null;
  quantity: number;
  title: string;
  originalUnitPriceSet: { shopMoney: { amount: string } };
}

interface OrderLineItemConnection {
  pageInfo: PageInfo;
  nodes: OrderLineItemNode[];
}

interface OrderNode {
  id: string;
  legacyResourceId: string;
  number: number;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  tags: string[];
  lineItems: OrderLineItemConnection;
}

interface OrdersData {
  orders: { pageInfo: PageInfo; nodes: OrderNode[] };
}

interface OrderLineItemsData {
  order: { lineItems: OrderLineItemConnection } | null;
}

// REST (and REST-shaped webhook payloads) only ever report these three
// fulfillment statuses; every other GraphQL display status is `null` there.
const REST_FULFILLMENT_STATUS: Record<string, string> = {
  FULFILLED: "fulfilled",
  PARTIALLY_FULFILLED: "partial",
  RESTOCKED: "restocked",
};

async function fetchAllOrderLineItems(
  shopDomain: string,
  accessToken: string,
  order: OrderNode
): Promise<OrderLineItemNode[]> {
  const lineItems = [...order.lineItems.nodes];
  let cursor = order.lineItems.pageInfo.hasNextPage ? order.lineItems.pageInfo.endCursor : null;

  while (cursor) {
    const data: OrderLineItemsData = await shopifyGraphql<OrderLineItemsData>(
      shopDomain,
      accessToken,
      ORDER_LINE_ITEMS_QUERY,
      { id: order.id, cursor }
    );

    if (!data.order) break;

    lineItems.push(...data.order.lineItems.nodes);
    const { pageInfo } = data.order.lineItems;
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  }

  return lineItems;
}

/**
 * Map a GraphQL order onto the REST-shaped ShopifyOrder that webhook
 * payloads also use, so webhook, cron, and backfill upserts agree on every
 * column. `id` must be the numeric legacyResourceId, not the GID, since
 * orders.external_order_id is String(id).
 */
function toShopifyOrder(order: OrderNode, lineItems: OrderLineItemNode[]): ShopifyOrder {
  return {
    id: Number(order.legacyResourceId),
    order_number: order.number,
    financial_status: order.displayFinancialStatus ? order.displayFinancialStatus.toLowerCase() : null,
    fulfillment_status: REST_FULFILLMENT_STATUS[order.displayFulfillmentStatus] ?? null,
    total_price: order.totalPriceSet.shopMoney.amount,
    currency: order.totalPriceSet.shopMoney.currencyCode,
    created_at: order.createdAt,
    cancelled_at: order.cancelledAt,
    source_name: order.sourceName,
    tags: order.tags.join(", "),
    line_items: lineItems.map((lineItem) => ({
      sku: lineItem.sku,
      quantity: lineItem.quantity,
      price: lineItem.originalUnitPriceSet.shopMoney.amount,
      title: lineItem.title,
    })),
  };
}

/**
 * Fetch every order created at or after `sinceISODate`. The GraphQL
 * `orders` connection has no default status filter, so cancelled and
 * closed orders are included (REST needed `status=any` for this).
 */
export async function fetchShopifyOrdersSince(
  shopDomain: string,
  accessToken: string,
  sinceISODate: string
): Promise<ShopifyOrder[]> {
  const orders: ShopifyOrder[] = [];
  let cursor: string | null = null;

  do {
    const data: OrdersData = await shopifyGraphql<OrdersData>(shopDomain, accessToken, ORDERS_QUERY, {
      cursor,
      query: `created_at:>='${sinceISODate}'`,
    });

    for (const order of data.orders.nodes) {
      const lineItems = await fetchAllOrderLineItems(shopDomain, accessToken, order);
      orders.push(toShopifyOrder(order, lineItems));
    }

    const { pageInfo } = data.orders;
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);

  return orders;
}

/**
 * Verify a webhook payload's HMAC-SHA256 signature against the store's
 * API secret key, using a constant-time comparison.
 */
export function verifyShopifyHmac(
  rawBody: string,
  hmacHeader: string | null,
  secret: string
): boolean {
  if (!hmacHeader) return false;

  const computedHmac = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  const computedBuffer = Buffer.from(computedHmac);
  const providedBuffer = Buffer.from(hmacHeader);

  if (computedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, providedBuffer);
}

/**
 * Build the URL to redirect a merchant to for Shopify's OAuth
 * authorization screen.
 */
export function buildAuthorizeUrl(
  shopDomain: string,
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const scopes = "read_products,read_orders";
  return `https://${shopDomain}/admin/oauth/authorize?client_id=${encodeURIComponent(clientId)}&scope=${encodeURIComponent(scopes)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
}

export interface ShopifyTokenSet {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

/**
 * Thrown when Shopify's token endpoint returns 401. For a refresh or a
 * migration this is final: the token is expired, already replaced, or the
 * app was uninstalled, so the merchant has to re-authorize through OAuth.
 */
export class ShopifyTokenRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopifyTokenRejectedError";
  }
}

const TOKEN_REQUEST_ATTEMPTS = 3;

// Bounds how long a single attempt can hold whatever lock or connection the
// caller is holding while it waits on Shopify's token endpoint (see
// lib/shopify-access-token.ts, which holds a row lock across this call). A
// timeout rejects the fetch, which the existing catch branch below treats
// like any other transient failure.
const TOKEN_REQUEST_TIMEOUT_MS = 15_000;

/**
 * POST to Shopify's token endpoint and parse an expiring offline token set.
 * Expiry times are measured from when the request started, so they're
 * never later than Shopify's own.
 */
async function requestShopifyTokenSet(
  shopDomain: string,
  params: Record<string, string>,
  { retryTransientFailures }: { retryTransientFailures: boolean }
): Promise<ShopifyTokenSet> {
  const requestedAt = Date.now();

  for (let attempt = 1; ; attempt++) {
    const canRetry = retryTransientFailures && attempt < TOKEN_REQUEST_ATTEMPTS;
    let response: Response;

    try {
      response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (canRetry) {
        await sleep(attempt * 1000);
        continue;
      }
      throw error;
    }

    if (response.status === 401) {
      const body = await response.text();
      throw new ShopifyTokenRejectedError(`Shopify rejected the token request: 401 ${body}`);
    }

    if ((response.status === 429 || response.status >= 500) && canRetry) {
      await sleep(attempt * 1000);
      continue;
    }

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Shopify token request failed: ${response.status} ${body}`);
    }

    const body = await response.json();

    if (
      typeof body.access_token !== "string" ||
      typeof body.refresh_token !== "string" ||
      typeof body.expires_in !== "number" ||
      typeof body.refresh_token_expires_in !== "number"
    ) {
      throw new Error("Shopify did not return an expiring offline access token");
    }

    return {
      accessToken: body.access_token,
      accessTokenExpiresAt: new Date(requestedAt + body.expires_in * 1000),
      refreshToken: body.refresh_token,
      refreshTokenExpiresAt: new Date(requestedAt + body.refresh_token_expires_in * 1000),
    };
  }
}

/**
 * Exchange an OAuth authorization code for an expiring offline token set.
 * Not retried: an authorization code is single-use.
 */
export async function exchangeOAuthCode(
  shopDomain: string,
  clientId: string,
  clientSecret: string,
  code: string
): Promise<ShopifyTokenSet> {
  return requestShopifyTokenSet(
    shopDomain,
    { client_id: clientId, client_secret: clientSecret, code, expiring: "1" },
    { retryTransientFailures: false }
  );
}

/**
 * Exchange a refresh token for a new access token and a new refresh token.
 * Transient failures retry with the same refresh token, which Shopify
 * keeps valid until the replacement is used.
 */
export async function refreshShopifyAccessToken(
  shopDomain: string,
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<ShopifyTokenSet> {
  return requestShopifyTokenSet(
    shopDomain,
    { client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refreshToken },
    { retryTransientFailures: true }
  );
}

/**
 * Swap a legacy non-expiring offline token for an expiring token set.
 * Shopify revokes the legacy token on success, so this is not retried.
 */
export async function migrateToExpiringOfflineToken(
  shopDomain: string,
  clientId: string,
  clientSecret: string,
  nonExpiringAccessToken: string
): Promise<ShopifyTokenSet> {
  return requestShopifyTokenSet(
    shopDomain,
    {
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: nonExpiringAccessToken,
      subject_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      requested_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      expiring: "1",
    },
    { retryTransientFailures: false }
  );
}

/** How long a signed OAuth state stays valid: long enough to approve the install, no longer. */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Cookie that ties an OAuth state to the browser that started the flow. */
export const OAUTH_STATE_COOKIE = "shopify_oauth_state";

/** Sent only to the start and callback routes. */
export const OAUTH_STATE_COOKIE_PATH = "/api/integrations/shopify/oauth";

/**
 * Sign a CSRF-protected state value carrying an organizationId through the
 * OAuth redirect round-trip.
 * Format: "{organizationId}:{backfillFlag}:{nonce}:{issuedAtMs}:{signature}".
 */
export function signState(
  organizationId: string,
  secret: string,
  backfillOrders: boolean = false,
  issuedAt: number = Date.now()
): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload = `${organizationId}:${backfillOrders ? "1" : "0"}:${nonce}:${issuedAt}`;
  const signature = crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");
  return `${payload}:${signature}`;
}

export interface VerifiedState {
  organizationId: string;
  backfillOrders: boolean;
  /** Must match the OAUTH_STATE_COOKIE value; see oauthStateMatchesCookie. */
  nonce: string;
}

/**
 * Verify a state value produced by signState. Returns its contents if the
 * signature is valid and it was issued within OAUTH_STATE_TTL_MS, null
 * otherwise.
 */
export function verifyState(state: string, secret: string, now: number = Date.now()): VerifiedState | null {
  const parts = state.split(":");
  if (parts.length !== 5) return null;

  const [organizationId, backfillFlag, nonce, issuedAtText, signature] = parts;
  const payload = `${organizationId}:${backfillFlag}:${nonce}:${issuedAtText}`;
  const expectedSignature = crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");

  const expectedBuffer = Buffer.from(expectedSignature);
  const providedBuffer = Buffer.from(signature);

  if (expectedBuffer.length !== providedBuffer.length) {
    return null;
  }

  if (!crypto.timingSafeEqual(expectedBuffer, providedBuffer)) {
    return null;
  }

  const age = now - Number(issuedAtText);
  if (!Number.isFinite(age) || age < 0 || age > OAUTH_STATE_TTL_MS) {
    return null;
  }

  return { organizationId, backfillOrders: backfillFlag === "1", nonce };
}

/**
 * True when the callback arrived in the browser that started the flow. Without
 * this, a state leaked from one browser could be replayed from another to link
 * an attacker's store to the victim's organization.
 */
export function oauthStateMatchesCookie(nonce: string, cookieValue: string | undefined): boolean {
  if (!nonce || !cookieValue) return false;
  const expected = Buffer.from(nonce);
  const provided = Buffer.from(cookieValue);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

/**
 * Verify Shopify's OAuth callback query-string signature: remove `hmac`,
 * sort the remaining params, join as `key=value` pairs with `&`, and
 * compare an HMAC-SHA256 hex digest against the provided `hmac` param.
 */
export function verifyOAuthCallbackHmac(searchParams: URLSearchParams, secret: string): boolean {
  const providedHmac = searchParams.get("hmac");
  if (!providedHmac) return false;

  const params: string[] = [];
  for (const [key, value] of searchParams.entries()) {
    if (key === "hmac") continue;
    params.push(`${key}=${value}`);
  }
  params.sort();
  const message = params.join("&");

  const computedHmac = crypto.createHmac("sha256", secret).update(message, "utf8").digest("hex");
  const computedBuffer = Buffer.from(computedHmac);
  const providedBuffer = Buffer.from(providedHmac);

  if (computedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, providedBuffer);
}
