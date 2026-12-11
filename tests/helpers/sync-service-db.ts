import { readFileSync } from "fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createId } from "@paralleldrive/cuid2";
import * as schema from "@/drizzle/schema";
import { organizations, products, productChannels } from "@/drizzle/schema";

export type TestDb = ReturnType<typeof drizzle<typeof schema>>;

// Every table this feature (or something it touches, like product_channels)
// writes to. Listed child-to-parent so FK order doesn't matter under CASCADE.
const TEST_TABLES = [
  "sync_service_listings",
  "sync_service_connections",
  "order_line_items",
  "orders",
  "product_channels",
  "products",
  "users",
  "organizations",
] as const;

// This harness owns its own database, shopkeep_sync_test, NOT shopkeep_test:
// that one belongs to the auth harness (tests/helpers/auth-harness.ts).
// Same server and credentials as TEST_DATABASE_URL, different
// database name. Vitest doesn't load .env.local into process.env, so fall
// back to reading it directly -- that's where this repo keeps the URL.
const SYNC_TEST_DATABASE = "shopkeep_sync_test";

function testDatabaseUrl(): string | undefined {
  let base = process.env.TEST_DATABASE_URL;
  if (!base) {
    try {
      base = /^TEST_DATABASE_URL=(.+)$/m.exec(readFileSync(".env.local", "utf8"))?.[1].trim();
    } catch {
      return undefined;
    }
  }
  if (!base) return undefined;

  const url = new URL(base);
  url.pathname = `/${SYNC_TEST_DATABASE}`;
  return url.toString();
}

let cached: { db: TestDb; client: postgres.Sql } | undefined;

/**
 * One shared client per test file. The code under test is pointed at this
 * same instance via `vi.mock("@/lib/db")`, so the
 * test's assertions and the code's writes go through one connection to one
 * database.
 */
export function getTestDb(): { db: TestDb; client: postgres.Sql } {
  if (cached) return cached;

  const url = testDatabaseUrl();
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set in the environment or .env.local. Its host and credentials are " +
        "reused for the shopkeep_sync_test database (see Tests in README.md)."
    );
  }
  if (new URL(url).pathname !== `/${SYNC_TEST_DATABASE}`) {
    throw new Error(`Refusing to truncate anything but ${SYNC_TEST_DATABASE}.`);
  }

  const client = postgres(url);
  cached = { db: drizzle(client, { schema }), client };
  return cached;
}

export async function truncateAll(client: postgres.Sql): Promise<void> {
  await client.unsafe(`TRUNCATE TABLE ${TEST_TABLES.join(", ")} RESTART IDENTITY CASCADE`);
}

export async function createTestOrganization(
  db: TestDb,
  overrides: Partial<typeof organizations.$inferInsert> = {}
) {
  const [org] = await db
    .insert(organizations)
    .values({ id: createId(), name: "Test Org", slug: createId(), ...overrides })
    .returning();
  return org;
}

export async function createTestProduct(
  db: TestDb,
  organizationId: string,
  overrides: Partial<typeof products.$inferInsert> = {}
) {
  const [product] = await db
    .insert(products)
    .values({ id: createId(), organizationId, name: "Test Product", sku: "TEST-SKU", ...overrides })
    .returning();
  return product;
}

export async function createTestProductChannel(
  db: TestDb,
  overrides: Partial<typeof productChannels.$inferInsert> &
    Pick<typeof productChannels.$inferInsert, "organizationId" | "productId" | "channel">
) {
  const [row] = await db
    .insert(productChannels)
    .values({ id: createId(), salePrice: "9.99", ...overrides })
    .returning();
  return row;
}
