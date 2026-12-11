import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { OAUTH_STATE_COOKIE, OAUTH_STATE_TTL_MS, signState } from "@/lib/shopify-client";

const CLIENT_SECRET = "test-client-secret";

const mockFindFirst = vi.fn();
const mockExchangeOAuthCode = vi.fn();

vi.mock("@/lib/db", () => ({
  db: { query: { shopifyConnections: { findFirst: mockFindFirst } } },
}));

vi.mock("@/lib/auth", () => ({
  requireOwner: vi.fn().mockResolvedValue({ organizationId: "org-1", role: "owner" }),
}));

vi.mock("@/lib/order-source-exclusivity", () => ({
  getOtherProviderConnection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/shopify-sync", () => ({ syncShopifyProduct: vi.fn() }));
vi.mock("@/lib/shopify-orders-sync", () => ({ syncShopifyOrder: vi.fn() }));
vi.mock("@/lib/shopify-access-token", () => ({ encryptedTokenColumns: vi.fn() }));

vi.mock("@/lib/shopify-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shopify-client")>()),
  // The callback's signature check is covered in shopify-client.test.ts.
  verifyOAuthCallbackHmac: () => true,
  exchangeOAuthCode: (...args: unknown[]) => mockExchangeOAuthCode(...args),
}));

const { GET: start } = await import("@/app/api/integrations/shopify/oauth/start/route");
const { GET: callback } = await import("@/app/api/integrations/shopify/oauth/callback/route");

function callbackRequest(state: string, cookie?: string) {
  const url = new URL("https://app.example.com/api/integrations/shopify/oauth/callback");
  url.searchParams.set("shop", "widgets.myshopify.com");
  url.searchParams.set("code", "auth-code");
  url.searchParams.set("state", state);
  return new NextRequest(url, { headers: cookie ? { cookie } : {} });
}

/** A merchant who hits a state failure must land on a page, not a JSON error. */
function expectSentBackToSettings(response: Response) {
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe("https://app.example.com/dashboard/settings?shopifyError=1");
}

describe("Shopify OAuth state binding", () => {
  const originalEnv = { id: process.env.SHOPIFY_CLIENT_ID, secret: process.env.SHOPIFY_CLIENT_SECRET };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHOPIFY_CLIENT_ID = "test-client-id";
    process.env.SHOPIFY_CLIENT_SECRET = CLIENT_SECRET;
    mockFindFirst.mockResolvedValue(undefined);
    // Stops the callback right after the state checks pass.
    mockExchangeOAuthCode.mockRejectedValue(new Error("stop after state checks"));
  });

  afterEach(() => {
    // Assigning undefined would store the string "undefined".
    if (originalEnv.id === undefined) delete process.env.SHOPIFY_CLIENT_ID;
    else process.env.SHOPIFY_CLIENT_ID = originalEnv.id;
    if (originalEnv.secret === undefined) delete process.env.SHOPIFY_CLIENT_SECRET;
    else process.env.SHOPIFY_CLIENT_SECRET = originalEnv.secret;
  });

  it("start sets an httpOnly cookie holding the nonce of the state it sends to Shopify", async () => {
    const response = await start(
      new NextRequest("https://app.example.com/api/integrations/shopify/oauth/start?shopDomain=widgets.myshopify.com")
    );

    const state = new URL(response.headers.get("location")!).searchParams.get("state")!;
    const cookie = response.cookies.get(OAUTH_STATE_COOKIE);

    expect(cookie?.value).toBe(state.split(":")[2]);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
  });

  it("callback sends the merchant back to settings when the browser has no state cookie", async () => {
    const state = signState("org-1", CLIENT_SECRET);

    const response = await callback(callbackRequest(state));

    expectSentBackToSettings(response);
    expect(mockExchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("callback sends the merchant back to settings when the cookie belongs to a different flow", async () => {
    const state = signState("org-1", CLIENT_SECRET);
    const otherNonce = signState("org-1", CLIENT_SECRET).split(":")[2];

    const response = await callback(callbackRequest(state, `${OAUTH_STATE_COOKIE}=${otherNonce}`));

    expectSentBackToSettings(response);
    expect(mockExchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("callback sends the merchant back to settings when the state has expired", async () => {
    const state = signState("org-1", CLIENT_SECRET, false, Date.now() - OAUTH_STATE_TTL_MS - 1000);
    const nonce = state.split(":")[2];

    const response = await callback(callbackRequest(state, `${OAUTH_STATE_COOKIE}=${nonce}`));

    expectSentBackToSettings(response);
    expect(mockExchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("callback proceeds to the code exchange when the cookie matches, and clears the cookie", async () => {
    const state = signState("org-1", CLIENT_SECRET);
    const nonce = state.split(":")[2];

    const response = await callback(callbackRequest(state, `${OAUTH_STATE_COOKIE}=${nonce}`));

    expect(mockExchangeOAuthCode).toHaveBeenCalled();
    expect(response.cookies.get(OAUTH_STATE_COOKIE)?.value).toBe("");
  });
});
