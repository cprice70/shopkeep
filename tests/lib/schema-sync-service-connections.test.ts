import { describe, it, expect } from "vitest";
import { orderSourceEnum, syncServiceConnections } from "@/drizzle/schema";

describe("sync_service schema", () => {
  it("adds sync_service to the order source enum", () => {
    expect(orderSourceEnum.enumValues).toContain("sync_service");
  });

  it("defines the sync_service_connections table with its expected columns", () => {
    expect(Object.keys(syncServiceConnections)).toEqual(
      expect.arrayContaining([
        "id",
        "organizationId",
        "serviceUrl",
        "subscriptionId",
        "pullToken",
        "signingSecret",
        "cursor",
        "lastPulledAt",
        "lastEventAt",
        "reauthorizationRequiredAt",
        "connectedAt",
      ])
    );
  });
});
