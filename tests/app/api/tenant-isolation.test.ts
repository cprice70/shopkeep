// @vitest-environment node
import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/drizzle/schema";
import type { SessionUser } from "@/types/auth";
import { createTestOrganization, getTestDb } from "../../helpers/sync-service-db";

/**
 * Cross-organization isolation for every session-authenticated API route.
 *
 * Two organizations live in a real Postgres database. Every request is made as
 * the owner of the "caller" organization and aims at the "victim"
 * organization's rows. A request passes only if it is refused, nothing of the
 * victim's appears in the response, and the victim's rows are byte-for-byte
 * what they were before.
 *
 * The last test fails when a route handler exists that this file neither
 * exercises nor lists in EXEMPT, so a new route can't skip the check.
 */

const session = vi.hoisted(() => ({ user: undefined as unknown }));
const feed = vi.hoisted(() => ({ remoteTenantId: "" }));

vi.mock("@/lib/db", async () => {
  const { getTestDb } = await import("../../helpers/sync-service-db");
  return { db: getTestDb().db };
});

vi.mock("@/lib/auth", () => ({
  requireAuth: async () => session.user,
  requireOwner: async () => session.user,
}));

vi.mock("@/lib/credential-encryption", () => ({
  encryptCredential: (value: string) => `enc:v1:${value}`,
  decryptCredential: (value: string) => value.replace(/^enc:v1:/, ""),
}));

vi.mock("@/lib/shipstation-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shipstation-client")>()),
  verifyShipStationCredentials: async () => true,
  unregisterShipStationWebhook: async () => undefined,
}));

vi.mock("@/lib/sync-service-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sync-service-client")>()),
  createFeedClient: () => ({ pull: async () => ({ remoteTenantId: feed.remoteTenantId }) }),
}));

const { db, client } = getTestDb();

const API_ROOT = path.resolve(__dirname, "../../../app/api");
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof HTTP_METHODS)[number];

/** Routes with no session to scope by. Each needs a reason; their tenant checks are tested elsewhere. */
const EXEMPT: Record<string, string> = {
  "auth/[...all]": "Better Auth's own handler (tests/lib/auth.integration.test.ts)",
  "cron/shipstation-orders": "bearer CRON_SECRET, walks every organization by design",
  "cron/shopify-orders": "bearer CRON_SECRET, walks every organization by design",
  "cron/sync-service-feed": "bearer CRON_SECRET, walks every organization by design",
  "webhooks/shopify": "tenant comes from the HMAC-verified delivery (tests/app/api/webhooks/shopify.test.ts)",
  "webhooks/sync-service": "tenant comes from the signed delivery (tests/app/api/webhooks/sync-service.test.ts)",
  "integrations/shopify/oauth/start": "redirect to Shopify; tenant is bound by the signed state (shopify-oauth.test.ts)",
  "integrations/shopify/oauth/callback": "no session; tenant is bound by the signed state (shopify-oauth.test.ts)",
};

function routeKeys(dir = API_ROOT): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return routeKeys(path.join(dir, entry.name));
    if (entry.name !== "route.ts") return [];
    return [path.relative(API_ROOT, dir).split(path.sep).join("/")];
  });
}

async function loadRoute(route: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ path.join(API_ROOT, route, "route.ts"));
}

interface CallOptions {
  id?: string;
  query?: Record<string, string>;
  body?: unknown;
}

const exercised = new Set<string>();

async function call(method: Method, route: string, options: CallOptions = {}) {
  exercised.add(`${method} ${route}`);
  const handler = (await loadRoute(route))[method] as (
    request: NextRequest,
    context: { params: { id?: string } }
  ) => Promise<Response>;

  const url = new URL(`http://localhost/api/${route.replace("[id]", options.id ?? "")}`);
  for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
  const request = new NextRequest(url, {
    method,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const response = await handler(request, { params: { id: options.id } });
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
}

const SHARED_SKU = "SHARED-SKU";
const SHARED_PART_SKU = "SHARED-PART-SKU";
const ORDERED_AT = new Date("2026-12-01T12:00:00Z");

async function one<T>(rows: Promise<T[]>): Promise<T> {
  const [row] = await rows;
  if (!row) throw new Error("Seed insert returned no row");
  return row;
}

/** An organization with one row in every business table. `label` marks its text so a leak is recognizable. */
async function seedOrganization(label: string) {
  const organization = await createTestOrganization(db, { name: `${label} org` });
  const organizationId = organization.id;

  const part = await one(
    db.insert(schema.parts).values({ organizationId, name: `${label} part`, sku: `${label}-PART`, qtyOnHand: 7 }).returning()
  );
  const product = await one(
    db.insert(schema.products).values({ organizationId, name: `${label} product`, sku: SHARED_SKU }).returning()
  );
  const productPart = await one(
    db.insert(schema.productParts).values({ organizationId, productId: product.id, partId: part.id, qtyRequired: 2 }).returning()
  );
  const channel = await one(
    db
      .insert(schema.productChannels)
      .values({ organizationId, productId: product.id, channel: "etsy", salePrice: "9.99" })
      .returning()
  );
  const shipment = await one(
    db
      .insert(schema.shipments)
      .values({ organizationId, productId: product.id, channel: "etsy", qty: 1, trackingNumber: `${label}-TRACK` })
      .returning()
  );
  const order = await one(
    db
      .insert(schema.orders)
      .values({
        organizationId,
        source: "sync_service",
        channel: "etsy",
        externalOrderId: `${label}-EXT-1`,
        orderNumber: `${label}-1001`,
        financialStatus: "paid",
        totalPrice: "19.98",
        currency: "USD",
        orderedAt: ORDERED_AT,
      })
      .returning()
  );
  const lineItem = await one(
    db
      .insert(schema.orderLineItems)
      .values({ orderId: order.id, productId: product.id, sku: SHARED_SKU, quantity: 2, price: "9.99", title: `${label} line` })
      .returning()
  );

  return { organization, part, product, productPart, channel, shipment, order, lineItem };
}

type Seeded = Awaited<ReturnType<typeof seedOrganization>>;

let victim: Seeded;
let caller: Seeded;
let victimIds: string[];
let baseline: unknown;

/** Every row the victim owns, for a before/after comparison. */
async function victimState() {
  const id = victim.organization.id;
  const orders = await db.select().from(schema.orders).where(eq(schema.orders.organizationId, id));
  return {
    parts: await db.select().from(schema.parts).where(eq(schema.parts.organizationId, id)),
    products: await db.select().from(schema.products).where(eq(schema.products.organizationId, id)),
    productParts: await db.select().from(schema.productParts).where(eq(schema.productParts.organizationId, id)),
    productChannels: await db.select().from(schema.productChannels).where(eq(schema.productChannels.organizationId, id)),
    shipments: await db.select().from(schema.shipments).where(eq(schema.shipments.organizationId, id)),
    licenseDocs: await db.select().from(schema.licenseDocs).where(eq(schema.licenseDocs.organizationId, id)),
    listings: await db.select().from(schema.syncServiceListings).where(eq(schema.syncServiceListings.organizationId, id)),
    orders,
    lineItems: await db
      .select()
      .from(schema.orderLineItems)
      .where(inArray(schema.orderLineItems.orderId, orders.map((order) => order.id))),
    shipstation: await db.select().from(schema.shipstationConnections).where(eq(schema.shipstationConnections.organizationId, id)),
    shopify: await db.select().from(schema.shopifyConnections).where(eq(schema.shopifyConnections.organizationId, id)),
    syncService: await db.select().from(schema.syncServiceConnections).where(eq(schema.syncServiceConnections.organizationId, id)),
    channelOwners: await db.select().from(schema.channelOrderOwners).where(eq(schema.channelOrderOwners.organizationId, id)),
  };
}

function expectNoLeak(text: string) {
  expect(text).not.toMatch(/victim/i);
  for (const id of victimIds) expect(text).not.toContain(id);
}

beforeAll(async () => {
  // Nothing here may reach a real service.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("Isolation tests must not make network calls");
    })
  );

  // A run that died before afterAll leaves its organizations behind.
  await db.delete(schema.organizations).where(inArray(schema.organizations.name, ["VICTIM org", "CALLER org"]));

  victim = await seedOrganization("VICTIM");
  caller = await seedOrganization("CALLER");

  const organizationId = victim.organization.id;
  // Extras only the victim has: a part sharing a SKU the caller will try to
  // claim, a Shopify listing for the SKU both sell, a license, and one of
  // each connection.
  await db.insert(schema.parts).values({ organizationId, name: "VICTIM shared part", sku: SHARED_PART_SKU });
  await db.insert(schema.syncServiceListings).values({
    organizationId,
    channel: "shopify",
    externalSku: SHARED_SKU,
    externalVariantId: "v1",
    title: "VICTIM listing",
    quantity: 5,
    lastSeenAt: ORDERED_AT,
  });
  await db
    .insert(schema.licenseDocs)
    .values({ organizationId, productId: victim.product.id, name: "VICTIM license", url: "https://example.com/victim.pdf" });
  await db.insert(schema.shipstationConnections).values({ organizationId, apiKey: "enc:v1:victim-key", apiSecret: "enc:v1:victim-secret" });
  await db
    .insert(schema.shopifyConnections)
    .values({ organizationId, shopDomain: `victim-${organizationId}.myshopify.com`, accessToken: "enc:v1:victim-token" });
  await db.insert(schema.syncServiceConnections).values({
    organizationId,
    serviceUrl: "https://victim.example",
    subscriptionId: "victim-subscription",
    pullToken: "enc:v1:victim-pull",
    signingSecret: "enc:v1:victim-signing",
  });

  baseline = await victimState();
  victimIds = [
    organizationId,
    ...Object.values(baseline as Record<string, { id: string }[]>).flatMap((rows) => rows.map((row) => row.id)),
  ];

  const user: SessionUser = {
    id: "caller-user",
    email: "caller@example.com",
    name: "Caller Owner",
    role: "owner",
    organizationId: caller.organization.id,
    secondStepOn: false,
  };
  session.user = user;
});

afterEach(async () => {
  expect(await victimState()).toEqual(baseline);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await db.delete(schema.organizations).where(inArray(schema.organizations.name, ["VICTIM org", "CALLER org"]));
  await client.end();
});

describe("tenant isolation: listing", () => {
  it.each(["orders", "parts", "products", "shipments"])("GET /api/%s returns only the caller's rows", async (route) => {
    const response = await call("GET", route);

    expect(response.status).toBe(200);
    expect(response.json.length).toBeGreaterThan(0);
    for (const row of response.json) expect(row.organizationId).toBe(caller.organization.id);
    expectNoLeak(response.text);
  });

  it("GET /api/orders/needed ignores the other organization's orders and stock for the same SKU", async () => {
    const response = await call("GET", "orders/needed", { query: { sources: "shopify,shipstation,sync_service" } });

    expect(response.status).toBe(200);
    expect(response.json.orders).toEqual([{ id: caller.order.id, itemCount: 2, blocked: false }]);
    // The victim has a Shopify listing for this SKU with 5 in stock and its own title; neither may show up here.
    expect(response.json.items).toEqual([
      { sku: SHARED_SKU, name: "CALLER product", quantity: 2, left: null, have: null, short: 0 },
    ]);
    expect(response.json.stockSyncedAt).toBeNull();
    expectNoLeak(response.text);
  });
});

describe("tenant isolation: another organization's rows", () => {
  const attacks: Array<[string, Method, string, () => CallOptions]> = [
    ["read an order", "GET", "orders/[id]", () => ({ id: victim.order.id })],

    ["read a part", "GET", "parts/[id]", () => ({ id: victim.part.id })],
    ["update a part", "PATCH", "parts/[id]", () => ({ id: victim.part.id, body: { qtyOnHand: 0 } })],
    ["delete a part", "DELETE", "parts/[id]", () => ({ id: victim.part.id })],

    ["read a product", "GET", "products/[id]", () => ({ id: victim.product.id })],
    ["update a product", "PATCH", "products/[id]", () => ({ id: victim.product.id, body: { name: "taken" } })],
    ["delete a product", "DELETE", "products/[id]", () => ({ id: victim.product.id })],

    ["read a shipment", "GET", "shipments/[id]", () => ({ id: victim.shipment.id })],
    ["update a shipment", "PATCH", "shipments/[id]", () => ({ id: victim.shipment.id, body: { status: "delivered" } })],
    ["delete a shipment", "DELETE", "shipments/[id]", () => ({ id: victim.shipment.id })],
    [
      "create a shipment for its product",
      "POST",
      "shipments",
      () => ({ body: { productId: victim.product.id, qty: 1, channel: "amazon" } }),
    ],

    [
      "add its own part to the other product's parts list",
      "POST",
      "products/[id]/parts",
      () => ({ id: victim.product.id, body: { partId: caller.part.id, qtyRequired: 1 } }),
    ],
    [
      "add the other organization's part to its own product",
      "POST",
      "products/[id]/parts",
      () => ({ id: caller.product.id, body: { partId: victim.part.id, qtyRequired: 1 } }),
    ],
    [
      "change a parts-list quantity",
      "PATCH",
      "products/[id]/parts",
      () => ({ id: victim.product.id, query: { partId: victim.part.id }, body: { qtyRequired: 99 } }),
    ],
    [
      "change a parts-list quantity through its own product",
      "PATCH",
      "products/[id]/parts",
      () => ({ id: caller.product.id, query: { partId: victim.part.id }, body: { qtyRequired: 99 } }),
    ],
    [
      "remove a parts-list entry",
      "DELETE",
      "products/[id]/parts",
      () => ({ id: victim.product.id, query: { partId: victim.part.id } }),
    ],
    [
      "remove a parts-list entry through its own product",
      "DELETE",
      "products/[id]/parts",
      () => ({ id: caller.product.id, query: { partId: victim.part.id } }),
    ],

    [
      "add a channel listing",
      "POST",
      "products/[id]/channels",
      () => ({ id: victim.product.id, body: { channel: "amazon", salePrice: "5.00" } }),
    ],
    [
      "reprice a channel listing",
      "PATCH",
      "products/[id]/channels",
      () => ({ id: victim.product.id, query: { channelId: victim.channel.id }, body: { salePrice: "0.01" } }),
    ],
    [
      "reprice a channel listing through its own product",
      "PATCH",
      "products/[id]/channels",
      () => ({ id: caller.product.id, query: { channelId: victim.channel.id }, body: { salePrice: "0.01" } }),
    ],
    [
      "remove a channel listing",
      "DELETE",
      "products/[id]/channels",
      () => ({ id: victim.product.id, query: { channelId: victim.channel.id } }),
    ],
    [
      "remove a channel listing through its own product",
      "DELETE",
      "products/[id]/channels",
      () => ({ id: caller.product.id, query: { channelId: victim.channel.id } }),
    ],
  ];

  it.each(attacks)("cannot %s", async (_label, method, route, options) => {
    const response = await call(method, route, options());

    expect(response.status).toBe(404);
    expectNoLeak(response.text);
  });

  it("skips the other organization's products in a bulk channel add", async () => {
    const response = await call("POST", "products/channels/bulk", {
      body: { productIds: [victim.product.id], channel: "amazon", salePrice: "5.00" },
    });

    expect(response.status).toBe(200);
    expect(response.json).toEqual({ added: 0, skipped: 0 });
  });
});

describe("tenant isolation: creating", () => {
  it("lets the caller reuse a part SKU the other organization already has, as its own row", async () => {
    const response = await call("POST", "parts", { body: { name: "Caller shared part", sku: SHARED_PART_SKU } });

    expect(response.status).toBe(201);
    expect(response.json.organizationId).toBe(caller.organization.id);
  });

  it("creates products in the caller's organization", async () => {
    const response = await call("POST", "products", { body: { name: "Caller second product", sku: "CALLER-ONLY" } });

    expect(response.status).toBe(201);
    expect(response.json.organizationId).toBe(caller.organization.id);
  });
});

describe("tenant isolation: integrations", () => {
  // The victim has every connection; the caller has none.
  it.each<[Method, string]>([
    ["GET", "integrations/shipstation/connect"],
    ["GET", "integrations/shopify/connect"],
    ["GET", "integrations/sync-service/connect"],
    ["POST", "integrations/shipstation/disconnect"],
    ["POST", "integrations/shipstation/backfill-fulfillment-status"],
    ["POST", "integrations/shopify/disconnect"],
    ["POST", "integrations/shopify/backfill-channels"],
  ])("%s /api/%s finds no connection for the caller", async (method, route) => {
    const response = await call(method, route);

    expect(response.status).toBe(404);
    expectNoLeak(response.text);
  });

  it("connects ShipStation for the caller only", async () => {
    const response = await call("POST", "integrations/shipstation/connect", {
      body: { apiKey: "caller-key", apiSecret: "caller-secret" },
    });

    expect(response.status).toBe(200);
    const mine = await db
      .select()
      .from(schema.shipstationConnections)
      .where(eq(schema.shipstationConnections.organizationId, caller.organization.id));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.apiKey).toBe("enc:v1:caller-key");

    await db
      .delete(schema.shipstationConnections)
      .where(eq(schema.shipstationConnections.organizationId, caller.organization.id));
  });

  it("refuses a sync service subscription that belongs to the other organization", async () => {
    feed.remoteTenantId = victim.organization.id;

    const response = await call("POST", "integrations/sync-service/connect", {
      body: {
        serviceUrl: "https://feed.example",
        subscriptionId: "stolen-subscription",
        pullToken: "stolen-pull",
        signingSecret: "stolen-signing",
      },
    });

    expect(response.status).toBe(400);
    const mine = await db
      .select()
      .from(schema.syncServiceConnections)
      .where(eq(schema.syncServiceConnections.organizationId, caller.organization.id));
    expect(mine).toHaveLength(0);
  });
});

// Keep this last: it reads what the tests above exercised.
describe("tenant isolation: coverage", () => {
  it("has no stale exemptions", () => {
    const routes = new Set(routeKeys());
    expect(Object.keys(EXEMPT).filter((route) => !routes.has(route))).toEqual([]);
  });

  it("exercises every handler of every route that isn't exempt", async () => {
    const missing: string[] = [];

    for (const route of routeKeys()) {
      if (route in EXEMPT) continue;
      const handlers = await loadRoute(route);
      for (const method of HTTP_METHODS) {
        if (typeof handlers[method] === "function" && !exercised.has(`${method} ${route}`)) {
          missing.push(`${method} /api/${route}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
