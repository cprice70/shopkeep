import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { twoFactors, users } from "@/drizzle/schema";

describe("two_factors table", () => {
  const config = getTableConfig(twoFactors);

  it("is named two_factors and has the columns the plugin writes", () => {
    expect(config.name).toBe("two_factors");
    expect(config.columns.map((c) => c.name).sort()).toEqual(
      ["backup_codes", "failed_verification_count", "id", "locked_until", "secret", "user_id", "verified"].sort()
    );
  });

  it("exposes the property names the plugin's model uses", () => {
    for (const key of ["secret", "backupCodes", "userId", "verified", "failedVerificationCount", "lockedUntil"]) {
      expect(twoFactors).toHaveProperty(key);
    }
  });

  it("deletes a person's authenticator setup with the person", () => {
    expect(config.foreignKeys).toHaveLength(1);
    expect(config.foreignKeys[0].onDelete).toBe("cascade");
  });

  it("indexes the lookup by person", () => {
    const indexed = config.indexes.map((i) => i.config.columns.map((c) => ("name" in c ? c.name : "")).join(","));
    expect(indexed).toContain("user_id");
  });
});

describe("users.two_factor_enabled", () => {
  it("exists and starts false", () => {
    const column = getTableConfig(users).columns.find((c) => c.name === "two_factor_enabled");
    expect(column).toBeDefined();
    expect(column!.default).toBe(false);
    expect(users).toHaveProperty("twoFactorEnabled");
  });
});
