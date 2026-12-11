import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { passkeys } from "@/drizzle/schema";

describe("passkeys table", () => {
  const config = getTableConfig(passkeys);

  it("is named passkeys and has the columns the plugin writes", () => {
    expect(config.name).toBe("passkeys");
    expect(config.columns.map((c) => c.name).sort()).toEqual(
      [
        "aaguid",
        "backed_up",
        "counter",
        "created_at",
        "credential_id",
        "device_type",
        "id",
        "name",
        "public_key",
        "transports",
        "user_id",
      ].sort()
    );
  });

  it("exposes the property names the plugin's model uses", () => {
    for (const key of ["publicKey", "userId", "credentialID", "deviceType", "backedUp", "createdAt"]) {
      expect(passkeys).toHaveProperty(key);
    }
  });

  it("deletes a person's passkeys with the person", () => {
    expect(config.foreignKeys).toHaveLength(1);
    expect(config.foreignKeys[0].onDelete).toBe("cascade");
  });

  it("indexes the lookups sign-in and the account page make", () => {
    const indexed = config.indexes.map((i) => i.config.columns.map((c) => ("name" in c ? c.name : "")).join(","));
    expect(indexed).toEqual(expect.arrayContaining(["user_id", "credential_id"]));
  });
});
