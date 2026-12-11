import { describe, it, expect } from "vitest";
import { syncServiceListings } from "@/drizzle/schema";

describe("sync_service_listings schema", () => {
  it("defines the expected columns", () => {
    expect(Object.keys(syncServiceListings)).toEqual(
      expect.arrayContaining([
        "id",
        "organizationId",
        "channel",
        "externalSku",
        "externalVariantId",
        "externalId",
        "title",
        "barcode",
        "quantity",
        "status",
        "productId",
        "lastSeenAt",
        "removedAt",
      ])
    );
  });
});
