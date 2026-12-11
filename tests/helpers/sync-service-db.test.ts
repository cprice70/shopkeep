import { describe, it, expect, afterAll } from "vitest";
import { getTestDb, truncateAll, createTestOrganization } from "./sync-service-db";
import { organizations } from "@/drizzle/schema";
import { eq } from "drizzle-orm";

describe("sync-service-db test harness", () => {
  const { db, client } = getTestDb();

  afterAll(async () => {
    await client.end();
  });

  it("connects to a real database and can round-trip a row", async () => {
    await truncateAll(client);
    const org = await createTestOrganization(db, { name: "Harness Org" });

    const found = await db.query.organizations.findFirst({ where: eq(organizations.id, org.id) });

    expect(found?.name).toBe("Harness Org");
  });

  it("truncateAll clears rows written by a previous test", async () => {
    await truncateAll(client);
    const remaining = await db.query.organizations.findMany();
    expect(remaining).toHaveLength(0);
  });
});
