import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import {
  verifyShopifyHmac,
  signState,
  verifyState,
  oauthStateMatchesCookie,
  OAUTH_STATE_TTL_MS,
  verifyOAuthCallbackHmac,
  fetchShopifyOrdersSince,
  registerShopifyWebhooks,
  shopifyGraphql,
  SHOPIFY_API_VERSION,
  fetchAllShopifyProducts,
  unregisterShopifyWebhooks,
  exchangeOAuthCode,
  refreshShopifyAccessToken,
  migrateToExpiringOfflineToken,
  ShopifyTokenRejectedError,
  ShopifyUnauthorizedError,
} from "@/lib/shopify-client";

function computeHmac(rawBody: string, secretKey: string): string {
  return crypto.createHmac("sha256", secretKey).update(rawBody, "utf8").digest("base64");
}

function graphqlResponse(data: unknown) {
  return { ok: true, status: 200, headers: new Headers(), json: async () => ({ data }) };
}

function graphqlErrorResponse(errors: unknown[], extensions?: unknown) {
  return { ok: true, status: 200, headers: new Headers(), json: async () => ({ errors, extensions }) };
}

function requestBody(fetchMock: ReturnType<typeof vi.fn>, callIndex: number): any {
  return JSON.parse(fetchMock.mock.calls[callIndex][1].body);
}

describe("verifyShopifyHmac", () => {
  const secret = "test-secret";
  const body = JSON.stringify({ id: 123, title: "Widget" });

  it("returns true for a valid signature", () => {
    const validHmac = computeHmac(body, secret);
    expect(verifyShopifyHmac(body, validHmac, secret)).toBe(true);
  });

  it("returns false for a tampered body", () => {
    const validHmac = computeHmac(body, secret);
    const tamperedBody = JSON.stringify({ id: 123, title: "Tampered" });
    expect(verifyShopifyHmac(tamperedBody, validHmac, secret)).toBe(false);
  });

  it("returns false for a tampered signature", () => {
    expect(verifyShopifyHmac(body, "not-a-real-signature==", secret)).toBe(false);
  });

  it("returns false when the header is missing", () => {
    expect(verifyShopifyHmac(body, null, secret)).toBe(false);
  });

  it("returns false when using the wrong secret", () => {
    const validHmac = computeHmac(body, secret);
    expect(verifyShopifyHmac(body, validHmac, "wrong-secret")).toBe(false);
  });
});

describe("signState / verifyState", () => {
  const secret = "test-client-secret";

  it("verifies a state it signed and recovers the organizationId, backfillOrders flag and nonce", () => {
    const state = signState("org-123", secret, true);
    const nonce = state.split(":")[2];
    expect(verifyState(state, secret)).toEqual({ organizationId: "org-123", backfillOrders: true, nonce });
  });

  it("defaults backfillOrders to false when not specified", () => {
    const state = signState("org-123", secret);
    expect(verifyState(state, secret)).toMatchObject({ organizationId: "org-123", backfillOrders: false });
  });

  it("accepts a state just inside its lifetime", () => {
    const issuedAt = Date.UTC(2026, 10, 22, 12, 0, 0);
    const state = signState("org-123", secret, false, issuedAt);
    expect(verifyState(state, secret, issuedAt + OAUTH_STATE_TTL_MS)).not.toBeNull();
  });

  it("rejects a state older than its lifetime", () => {
    const issuedAt = Date.UTC(2026, 10, 22, 12, 0, 0);
    const state = signState("org-123", secret, false, issuedAt);
    expect(verifyState(state, secret, issuedAt + OAUTH_STATE_TTL_MS + 1)).toBeNull();
  });

  it("rejects a state issued in the future", () => {
    const now = Date.UTC(2026, 10, 22, 12, 0, 0);
    const state = signState("org-123", secret, false, now + 5 * 60_000);
    expect(verifyState(state, secret, now)).toBeNull();
  });

  it("rejects a tampered issue time", () => {
    const issuedAt = Date.UTC(2026, 10, 22, 12, 0, 0);
    const state = signState("org-123", secret, false, issuedAt);
    const [organizationId, flag, nonce, , signature] = state.split(":");
    const later = issuedAt + 60 * 60_000;
    const tampered = `${organizationId}:${flag}:${nonce}:${later}:${signature}`;
    expect(verifyState(tampered, secret, later)).toBeNull();
  });

  it("rejects a tampered organizationId", () => {
    const state = signState("org-123", secret);
    const [, ...rest] = state.split(":");
    expect(verifyState(["org-456", ...rest].join(":"), secret)).toBeNull();
  });

  it("rejects a tampered backfill flag", () => {
    const state = signState("org-123", secret, false);
    const parts = state.split(":");
    parts[1] = "1";
    expect(verifyState(parts.join(":"), secret)).toBeNull();
  });

  it("rejects a tampered nonce", () => {
    const state = signState("org-123", secret);
    const parts = state.split(":");
    parts[2] = "different-nonce";
    expect(verifyState(parts.join(":"), secret)).toBeNull();
  });

  it("rejects a tampered signature", () => {
    const state = signState("org-123", secret);
    const parts = state.split(":");
    parts[4] = "not-a-real-signature";
    expect(verifyState(parts.join(":"), secret)).toBeNull();
  });

  it("rejects malformed state", () => {
    expect(verifyState("not-enough-parts", secret)).toBeNull();
  });

  it("rejects a state signed with a different secret", () => {
    const state = signState("org-123", secret);
    expect(verifyState(state, "wrong-secret")).toBeNull();
  });
});

describe("oauthStateMatchesCookie", () => {
  it("matches the nonce the state was issued with", () => {
    expect(oauthStateMatchesCookie("abc123", "abc123")).toBe(true);
  });

  it("rejects a different nonce", () => {
    expect(oauthStateMatchesCookie("abc123", "abc124")).toBe(false);
  });

  it("rejects a missing cookie", () => {
    expect(oauthStateMatchesCookie("abc123", undefined)).toBe(false);
  });

  it("rejects an empty cookie against an empty nonce", () => {
    expect(oauthStateMatchesCookie("", "")).toBe(false);
  });
});

describe("verifyOAuthCallbackHmac", () => {
  const secret = "test-client-secret";

  function computeExpectedHmac(params: Record<string, string>): string {
    const parts = Object.entries(params)
      .filter(([key]) => key !== "hmac")
      .map(([key, value]) => `${key}=${value}`)
      .sort();
    return crypto.createHmac("sha256", secret).update(parts.join("&"), "utf8").digest("hex");
  }

  it("returns true for a valid callback signature", () => {
    const params = {
      shop: "test-shop.myshopify.com",
      code: "abc123",
      state: "org-1:nonce:sig",
      timestamp: "1234567890",
    };
    const hmac = computeExpectedHmac(params);
    const searchParams = new URLSearchParams({ ...params, hmac });
    expect(verifyOAuthCallbackHmac(searchParams, secret)).toBe(true);
  });

  it("returns false for a tampered query string", () => {
    const params = {
      shop: "test-shop.myshopify.com",
      code: "abc123",
      state: "org-1:nonce:sig",
      timestamp: "1234567890",
    };
    const hmac = computeExpectedHmac(params);
    const searchParams = new URLSearchParams({ ...params, code: "tampered", hmac });
    expect(verifyOAuthCallbackHmac(searchParams, secret)).toBe(false);
  });

  it("returns false when the hmac param is missing", () => {
    const searchParams = new URLSearchParams({ shop: "test-shop.myshopify.com" });
    expect(verifyOAuthCallbackHmac(searchParams, secret)).toBe(false);
  });
});

describe("fetchShopifyOrdersSince", () => {
  const shopDomain = "test-shop.myshopify.com";
  const accessToken = "test-token";
  const lineItemNode = (sku: string, amount: string) => ({
    sku,
    quantity: 2,
    title: `Title ${sku}`,
    originalUnitPriceSet: { shopMoney: { amount } },
  });
  const orderNode = (overrides: Record<string, unknown> = {}) => ({
    id: "gid://shopify/Order/5550000000001",
    legacyResourceId: "5550000000001",
    number: 1001,
    displayFinancialStatus: "PARTIALLY_REFUNDED",
    displayFulfillmentStatus: "PARTIALLY_FULFILLED",
    totalPriceSet: { shopMoney: { amount: "39.98", currencyCode: "USD" } },
    createdAt: "2026-07-10T12:00:00Z",
    cancelledAt: null,
    sourceName: "web",
    tags: ["Etsy", "Priority"],
    lineItems: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [lineItemNode("WID-1", "19.99")] },
    ...overrides,
  });
  const ordersPage = (nodes: unknown[], pageInfo = { hasNextPage: false, endCursor: null as string | null }) =>
    graphqlResponse({ orders: { pageInfo, nodes } });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps a GraphQL order onto the REST-shaped ShopifyOrder and filters by created_at", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(ordersPage([orderNode()]));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z");

    expect(result).toEqual([
      {
        id: 5550000000001,
        order_number: 1001,
        financial_status: "partially_refunded",
        fulfillment_status: "partial",
        total_price: "39.98",
        currency: "USD",
        created_at: "2026-07-10T12:00:00Z",
        cancelled_at: null,
        source_name: "web",
        tags: "Etsy, Priority",
        line_items: [{ sku: "WID-1", quantity: 2, price: "19.99", title: "Title WID-1" }],
      },
    ]);
    expect(requestBody(fetchMock, 0).variables).toEqual({
      cursor: null,
      query: "created_at:>='2026-07-02T00:00:00Z'",
    });
    // 40 orders x 5 line items keeps the requested cost (~843) under
    // Shopify's 1,000-point single-query limit.
    expect(requestBody(fetchMock, 0).query).toContain("orders(first: 40");
    expect(requestBody(fetchMock, 0).query).toContain("lineItems(first: 5)");
  });

  it("follows pageInfo cursors across pages", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ordersPage([orderNode()], { hasNextPage: true, endCursor: "orders-1" }))
      .mockResolvedValueOnce(
        ordersPage([orderNode({ legacyResourceId: "5550000000002", number: 1002 })])
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z");

    expect(result.map((order) => order.order_number)).toEqual([1001, 1002]);
    expect(requestBody(fetchMock, 1).variables.cursor).toBe("orders-1");
  });

  it.each([
    ["FULFILLED", "fulfilled"],
    ["PARTIALLY_FULFILLED", "partial"],
    ["RESTOCKED", "restocked"],
    ["UNFULFILLED", null],
    ["IN_PROGRESS", null],
    ["ON_HOLD", null],
  ])("maps displayFulfillmentStatus %s to REST fulfillment_status %s", async (displayStatus, restStatus) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(ordersPage([orderNode({ displayFulfillmentStatus: displayStatus })]))
    );

    const [order] = await fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z");

    expect(order.fulfillment_status).toBe(restStatus);
  });

  it("maps a missing financial status to null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(ordersPage([orderNode({ displayFinancialStatus: null })]))
    );

    const [order] = await fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z");

    expect(order.financial_status).toBeNull();
  });

  it("fetches remaining line items when an order has more than the first page", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        ordersPage([
          orderNode({
            lineItems: {
              pageInfo: { hasNextPage: true, endCursor: "line-items-1" },
              nodes: [lineItemNode("WID-1", "19.99")],
            },
          }),
        ])
      )
      .mockResolvedValueOnce(
        graphqlResponse({
          order: {
            lineItems: {
              pageInfo: { hasNextPage: false, endCursor: "line-items-2" },
              nodes: [lineItemNode("GAD-1", "5.00")],
            },
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const [order] = await fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z");

    expect(order.line_items.map((lineItem) => lineItem.sku)).toEqual(["WID-1", "GAD-1"]);
    expect(requestBody(fetchMock, 1).variables).toEqual({
      id: "gid://shopify/Order/5550000000001",
      cursor: "line-items-1",
    });
  });

  it("throws when the response is not ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({ ok: false, status: 500, headers: new Headers(), text: async () => "boom" })
    );

    await expect(
      fetchShopifyOrdersSince(shopDomain, accessToken, "2026-07-02T00:00:00Z")
    ).rejects.toThrow("Shopify GraphQL request failed: 500 boom");
  });
});

describe("registerShopifyWebhooks", () => {
  const shopDomain = "test-shop.myshopify.com";
  const accessToken = "test-token";
  const callbackBaseUrl = "https://app.example.com";
  const createResult = (userErrors: unknown[] = []) =>
    graphqlResponse({
      webhookSubscriptionCreate: {
        webhookSubscription: userErrors.length ? null : { id: "gid://shopify/WebhookSubscription/1" },
        userErrors,
      },
    });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates a subscription for every topic using the GraphQL enum and uri", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createResult());
    vi.stubGlobal("fetch", fetchMock);

    await registerShopifyWebhooks(shopDomain, accessToken, callbackBaseUrl);

    expect(fetchMock).toHaveBeenCalledTimes(6); // 3 product topics + 3 order topics
    const variables = fetchMock.mock.calls.map((_, index) => requestBody(fetchMock, index).variables);
    expect(variables.map((variable) => variable.topic)).toEqual([
      "PRODUCTS_CREATE",
      "PRODUCTS_UPDATE",
      "PRODUCTS_DELETE",
      "ORDERS_CREATE",
      "ORDERS_UPDATED",
      "ORDERS_CANCELLED",
    ]);
    expect(variables[0].webhookSubscription).toEqual({
      uri: "https://app.example.com/api/webhooks/shopify",
      format: "JSON",
    });
    expect(requestBody(fetchMock, 0).query).toContain("webhookSubscriptionCreate");
  });

  it("skips a topic that's already registered instead of throwing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createResult())
      .mockResolvedValueOnce(
        createResult([{ field: ["webhookSubscription", "callbackUrl"], message: "Address for this topic has already been taken" }])
      )
      .mockResolvedValue(createResult());
    vi.stubGlobal("fetch", fetchMock);

    await expect(registerShopifyWebhooks(shopDomain, accessToken, callbackBaseUrl)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("throws when an already-registered error is mixed with a real error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        createResult([
          { field: ["webhookSubscription", "uri"], message: "Address for this topic has already been taken" },
          { field: ["webhookSubscription", "format"], message: "Format is invalid" },
        ])
      )
    );

    await expect(registerShopifyWebhooks(shopDomain, accessToken, callbackBaseUrl)).rejects.toThrow(
      "Failed to register products/create webhook: Address for this topic has already been taken; Format is invalid"
    );
  });

  it("throws for any other userErrors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(createResult([{ field: ["webhookSubscription", "uri"], message: "Address is invalid" }]))
    );

    await expect(registerShopifyWebhooks(shopDomain, accessToken, callbackBaseUrl)).rejects.toThrow(
      "Failed to register products/create webhook: Address is invalid"
    );
  });
});

describe("unregisterShopifyWebhooks", () => {
  const shopDomain = "test-shop.myshopify.com";
  const accessToken = "test-token";
  const deleteResult = (userErrors: unknown[] = []) =>
    graphqlResponse({ webhookSubscriptionDelete: { deletedWebhookSubscriptionId: null, userErrors } });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("pages through subscriptions and deletes only ShopKeep's", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        graphqlResponse({
          webhookSubscriptions: {
            pageInfo: { hasNextPage: true, endCursor: "subscriptions-1" },
            nodes: [
              { id: "gid://shopify/WebhookSubscription/1", uri: "https://old.example.com/api/webhooks/shopify" },
              { id: "gid://shopify/WebhookSubscription/2", uri: "https://other-app.example.com/hooks" },
            ],
          },
        })
      )
      .mockResolvedValueOnce(
        graphqlResponse({
          webhookSubscriptions: {
            pageInfo: { hasNextPage: false, endCursor: "subscriptions-2" },
            nodes: [{ id: "gid://shopify/WebhookSubscription/3", uri: "https://app.example.com/api/webhooks/shopify" }],
          },
        })
      )
      .mockResolvedValue(deleteResult());
    vi.stubGlobal("fetch", fetchMock);

    await unregisterShopifyWebhooks(shopDomain, accessToken);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(requestBody(fetchMock, 1).variables).toEqual({ cursor: "subscriptions-1" });
    expect(requestBody(fetchMock, 2).variables).toEqual({ id: "gid://shopify/WebhookSubscription/1" });
    expect(requestBody(fetchMock, 3).variables).toEqual({ id: "gid://shopify/WebhookSubscription/3" });
  });

  it("logs delete userErrors without throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          graphqlResponse({
            webhookSubscriptions: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [{ id: "gid://shopify/WebhookSubscription/1", uri: "https://app.example.com/api/webhooks/shopify" }],
            },
          })
        )
        .mockResolvedValueOnce(deleteResult([{ field: ["id"], message: "Webhook subscription does not exist" }]))
    );

    await expect(unregisterShopifyWebhooks(shopDomain, accessToken)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to delete Shopify webhook subscription",
      expect.objectContaining({ id: "gid://shopify/WebhookSubscription/1" })
    );
  });
});

describe("shopifyGraphql", () => {
  const shopDomain = "test-shop.myshopify.com";
  const accessToken = "test-token";
  const query = "query { shop { name } }";

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("posts the query to the 2026-07 GraphQL endpoint with the access token header", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(graphqlResponse({ shop: { name: "Test" } }));
    vi.stubGlobal("fetch", fetchMock);

    const data = await shopifyGraphql(shopDomain, accessToken, query, { first: 1 });

    expect(SHOPIFY_API_VERSION).toBe("2026-07");
    expect(data).toEqual({ shop: { name: "Test" } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://test-shop.myshopify.com/admin/api/2026-07/graphql.json");
    expect(init.method).toBe("POST");
    expect(init.headers["X-Shopify-Access-Token"]).toBe("test-token");
    expect(JSON.parse(init.body)).toEqual({ query, variables: { first: 1 } });
  });

  it("throws when the response is not ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers(),
        text: async () => "Invalid API key or access token",
      })
    );

    await expect(shopifyGraphql(shopDomain, accessToken, query)).rejects.toThrow(
      "Shopify GraphQL request failed: 401 Invalid API key or access token"
    );
  });

  it("throws on GraphQL errors that aren't throttling", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(graphqlErrorResponse([{ message: "Field 'nope' doesn't exist on type 'Shop'" }]))
    );

    await expect(shopifyGraphql(shopDomain, accessToken, query)).rejects.toThrow(
      "Shopify GraphQL error: Field 'nope' doesn't exist on type 'Shop'"
    );
  });

  it("waits for the cost bucket to refill and retries a THROTTLED query", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        graphqlErrorResponse([{ message: "Throttled", extensions: { code: "THROTTLED" } }], {
          cost: {
            requestedQueryCost: 502,
            throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 102, restoreRate: 100 },
          },
        })
      )
      .mockResolvedValueOnce(graphqlResponse({ shop: { name: "Test" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = shopifyGraphql(shopDomain, accessToken, query);

    // (502 - 102) / 100 = 4 seconds
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ shop: { name: "Test" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("honors Retry-After on HTTP 429 and retries", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ "retry-after": "2" }), text: async () => "" })
      .mockResolvedValueOnce(graphqlResponse({ shop: { name: "Test" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = shopifyGraphql(shopDomain, accessToken, query);

    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toEqual({ shop: { name: "Test" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("waits 1 second on HTTP 429 without a Retry-After header", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers(), text: async () => "" })
      .mockResolvedValueOnce(graphqlResponse({ shop: { name: "Test" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = shopifyGraphql(shopDomain, accessToken, query);

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ shop: { name: "Test" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws when HTTP 429 persists through the final attempt", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => ({
      ok: false,
      status: 429,
      headers: new Headers({ "retry-after": "1" }),
      text: async () => "Too Many Requests",
    }));
    vi.stubGlobal("fetch", fetchMock);

    const assertion = expect(shopifyGraphql(shopDomain, accessToken, query)).rejects.toThrow(
      "Shopify GraphQL request failed: 429 Too Many Requests"
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("gives up after 5 throttled attempts", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockImplementation(async () =>
        graphqlErrorResponse([{ message: "Throttled", extensions: { code: "THROTTLED" } }])
      );
    vi.stubGlobal("fetch", fetchMock);

    const assertion = expect(shopifyGraphql(shopDomain, accessToken, query)).rejects.toThrow(
      "Shopify GraphQL error: Throttled"
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});

describe("fetchAllShopifyProducts", () => {
  const shopDomain = "test-shop.myshopify.com";
  const accessToken = "test-token";
  const widget = {
    id: "gid://shopify/Product/1",
    legacyResourceId: "1",
    title: "Widget",
    descriptionHtml: "<p>A widget</p>",
    productType: "Hardware",
  };
  const gadget = {
    id: "gid://shopify/Product/2",
    legacyResourceId: "2",
    title: "Gadget",
    descriptionHtml: "",
    productType: "",
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("follows pageInfo cursors and groups variants under their product", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        graphqlResponse({
          productVariants: {
            pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
            nodes: [
              { sku: "WID-S", price: "19.99", inventoryQuantity: 5, product: widget },
              { sku: "GAD-1", price: "5.00", inventoryQuantity: 2, product: gadget },
            ],
          },
        })
      )
      .mockResolvedValueOnce(
        graphqlResponse({
          productVariants: {
            pageInfo: { hasNextPage: false, endCursor: "cursor-2" },
            nodes: [{ sku: "WID-L", price: "21.99", inventoryQuantity: null, product: widget }],
          },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAllShopifyProducts(shopDomain, accessToken);

    expect(result).toEqual([
      {
        id: 1,
        title: "Widget",
        body_html: "<p>A widget</p>",
        product_type: "Hardware",
        variants: [
          { sku: "WID-S", price: "19.99", inventory_quantity: 5 },
          { sku: "WID-L", price: "21.99", inventory_quantity: 0 },
        ],
      },
      {
        id: 2,
        title: "Gadget",
        body_html: "",
        product_type: "",
        variants: [{ sku: "GAD-1", price: "5.00", inventory_quantity: 2 }],
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestBody(fetchMock, 0).query).toContain("productVariants(first: 250");
    expect(requestBody(fetchMock, 0).query).toContain("legacyResourceId");
    expect(requestBody(fetchMock, 0).variables).toEqual({ cursor: null });
    expect(requestBody(fetchMock, 1).variables).toEqual({ cursor: "cursor-1" });
  });
});

describe("Shopify token endpoint", () => {
  const shopDomain = "test-shop.myshopify.com";
  const now = new Date("2026-09-13T12:00:00Z");
  const tokenResponse = (overrides: Record<string, unknown> = {}) => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({
      access_token: "shpat_new",
      scope: "read_products,read_orders",
      expires_in: 3600,
      refresh_token: "shprt_new",
      refresh_token_expires_in: 7776000,
      ...overrides,
    }),
  });
  const formBody = (fetchMock: ReturnType<typeof vi.fn>, callIndex: number) =>
    Object.fromEntries(new URLSearchParams(fetchMock.mock.calls[callIndex][1].body));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("exchanges an OAuth code for an expiring token set", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tokenResponse());
    vi.stubGlobal("fetch", fetchMock);

    const tokenSet = await exchangeOAuthCode(shopDomain, "client-id", "client-secret", "auth-code");

    expect(tokenSet).toEqual({
      accessToken: "shpat_new",
      accessTokenExpiresAt: new Date("2026-09-13T13:00:00Z"),
      refreshToken: "shprt_new",
      refreshTokenExpiresAt: new Date("2026-12-12T12:00:00Z"),
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://test-shop.myshopify.com/admin/oauth/access_token");
    expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(formBody(fetchMock, 0)).toEqual({
      client_id: "client-id",
      client_secret: "client-secret",
      code: "auth-code",
      expiring: "1",
    });
  });

  it("throws when Shopify returns a non-expiring token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(tokenResponse({ refresh_token: undefined, expires_in: undefined }))
    );

    await expect(exchangeOAuthCode(shopDomain, "client-id", "client-secret", "auth-code")).rejects.toThrow(
      "Shopify did not return an expiring offline access token"
    );
  });

  it("refreshes with grant_type=refresh_token", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tokenResponse());
    vi.stubGlobal("fetch", fetchMock);

    await refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old");

    expect(formBody(fetchMock, 0)).toEqual({
      client_id: "client-id",
      client_secret: "client-secret",
      grant_type: "refresh_token",
      refresh_token: "shprt_old",
    });
  });

  it("passes an AbortSignal on the token endpoint request", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(tokenResponse());
    vi.stubGlobal("fetch", fetchMock);

    await refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old");

    const [, init] = fetchMock.mock.calls[0];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries a refresh after the request times out", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"))
      .mockResolvedValueOnce(tokenResponse());
    vi.stubGlobal("fetch", fetchMock);

    const result = refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old");
    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toMatchObject({ accessToken: "shpat_new" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a refresh after a 5xx or network error with the same refresh token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, headers: new Headers(), text: async () => "unavailable" })
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(tokenResponse());
    vi.stubGlobal("fetch", fetchMock);

    const result = refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old");
    await vi.advanceTimersByTimeAsync(3000);

    await expect(result).resolves.toMatchObject({ accessToken: "shpat_new" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(formBody(fetchMock, 2).refresh_token).toBe("shprt_old");
  });

  it("gives up on a refresh after 3 transient failures", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => ({ ok: false, status: 500, headers: new Headers(), text: async () => "boom" }));
    vi.stubGlobal("fetch", fetchMock);

    const assertion = expect(
      refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old")
    ).rejects.toThrow("Shopify token request failed: 500 boom");
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("throws ShopifyTokenRejectedError on 401 without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      headers: new Headers(),
      text: async () => '{"error":"invalid_request"}',
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await refreshShopifyAccessToken(shopDomain, "client-id", "client-secret", "shprt_old").catch(
      (caught) => caught
    );

    expect(error).toBeInstanceOf(ShopifyTokenRejectedError);
    expect(error.message).toBe('Shopify rejected the token request: 401 {"error":"invalid_request"}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("migrates a non-expiring token via token exchange without retrying", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 502, headers: new Headers(), text: async () => "bad gateway" });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      migrateToExpiringOfflineToken(shopDomain, "client-id", "client-secret", "shpat_legacy")
    ).rejects.toThrow("Shopify token request failed: 502 bad gateway");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(formBody(fetchMock, 0)).toEqual({
      client_id: "client-id",
      client_secret: "client-secret",
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: "shpat_legacy",
      subject_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      requested_token_type: "urn:shopify:params:oauth:token-type:offline-access-token",
      expiring: "1",
    });
  });
});

describe("shopifyGraphql 401", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws ShopifyUnauthorizedError so callers can refresh", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers(),
        text: async () => "Invalid API key or access token",
      })
    );

    const error: any = await shopifyGraphql("test-shop.myshopify.com", "shpat_old", "query { shop { name } }").catch(
      (caught) => caught
    );

    expect(error).toBeInstanceOf(ShopifyUnauthorizedError);
    expect(error.message).toBe("Shopify GraphQL request failed: 401 Invalid API key or access token");
  });
});
