// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/webhooks/shopify/route";
import { db } from "@/lib/db";

const mockDeleteWhere = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      shopifyConnections: { findFirst: vi.fn() },
      products: { findFirst: vi.fn() },
      productChannels: { findFirst: vi.fn() },
    },
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(() => ({ where: mockDeleteWhere })),
  },
}));

const CLIENT_SECRET = "test-client-secret";
const SHOP_DOMAIN = "test-shop.myshopify.com";

function webhookRequest(topic: string, body: unknown): NextRequest {
  const rawBody = JSON.stringify(body);
  const hmac = crypto.createHmac("sha256", CLIENT_SECRET).update(rawBody, "utf8").digest("base64");

  return new NextRequest("http://localhost/api/webhooks/shopify", {
    method: "POST",
    body: rawBody,
    headers: {
      "x-shopify-hmac-sha256": hmac,
      "x-shopify-shop-domain": SHOP_DOMAIN,
      "x-shopify-topic": topic,
    },
  });
}

describe("POST /api/webhooks/shopify — products/delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", CLIENT_SECRET);
    vi.spyOn(console, "error").mockImplementation(() => {});
    (db.query.shopifyConnections.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      organizationId: "org-1",
      shopDomain: SHOP_DOMAIN,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 200 for Shopify's id-only delete payload", async () => {
    const response = await POST(webhookRequest("products/delete", { id: 7891234567 }));

    expect(console.error).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an empty body", {}],
    ["a non-numeric id", { id: "abc" }],
  ])("acknowledges %s without deleting anything", async (_label, body) => {
    const response = await POST(webhookRequest("products/delete", body));

    expect(response.status).toBe(200);
    expect(db.delete).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "Ignoring Shopify products/delete payload without a numeric id",
      { shopDomain: SHOP_DOMAIN }
    );
  });
});
