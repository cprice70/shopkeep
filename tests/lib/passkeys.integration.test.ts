// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/drizzle/schema";
import { PASSKEY_FRESH_SECONDS } from "@/lib/auth/create-auth";
import { createHarness, testDatabaseUrl } from "../helpers/auth-harness";

describe.skipIf(!testDatabaseUrl)("passkeys", () => {
  const h = createHarness();

  afterAll(async () => {
    await h.cleanup();
  });

  async function member(name: string) {
    const headers = await h.signUpVerified(h.email(name), name);
    const session = await h.auth.api.getSession({ headers });
    return { headers, userId: session!.user.id };
  }

  async function passkeysOf(userId: string) {
    return h.db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, userId));
  }

  it("lists nothing for a new account", async () => {
    const { headers } = await member("pk-empty");
    const response = await h.request("/passkey/list-user-passkeys", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("refuses to list passkeys without a session", async () => {
    const response = await h.request("/passkey/list-user-passkeys");
    expect(response.status).toBe(401);
  });

  it("starts adding a passkey for a session that just signed in", async () => {
    const { headers } = await member("pk-fresh");
    const response = await h.request("/passkey/generate-register-options", { headers });
    expect(response.status).toBe(200);
    const options = await response.json();
    expect(options.rp).toEqual({ id: "localhost", name: "ShopKeep" });
  });

  it("refuses to start adding a passkey when the sign-in is older than 15 minutes", async () => {
    const { headers } = await member("pk-stale-add");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS + 1);
    const response = await h.request("/passkey/generate-register-options", { headers });
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("SESSION_NOT_FRESH");
  });

  it("still starts adding a passkey just inside 15 minutes", async () => {
    const { headers } = await member("pk-edge");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS - 30);
    const response = await h.request("/passkey/generate-register-options", { headers });
    expect(response.status).toBe(200);
  });

  it("refuses to remove a passkey when the sign-in is older than 15 minutes", async () => {
    const { headers, userId } = await member("pk-stale-remove");
    const { id } = await h.insertPasskey(userId, "Old laptop");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS + 1);
    const response = await h.request("/passkey/delete-passkey", { method: "POST", headers, body: { id } });
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("SESSION_NOT_FRESH");
    expect(await passkeysOf(userId)).toHaveLength(1);
  });

  it("removes a passkey for a session that just signed in", async () => {
    const { headers, userId } = await member("pk-remove");
    const { id } = await h.insertPasskey(userId, "Phone");
    const response = await h.request("/passkey/delete-passkey", { method: "POST", headers, body: { id } });
    expect(response.status).toBe(200);
    expect(await passkeysOf(userId)).toHaveLength(0);
  });

  it("renames a passkey even when the sign-in is old", async () => {
    const { headers, userId } = await member("pk-rename");
    const { id } = await h.insertPasskey(userId, "Phone");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS + 1);
    const response = await h.request("/passkey/update-passkey", { method: "POST", headers, body: { id, name: "Shop iPad" } });
    expect(response.status).toBe(200);
    expect((await passkeysOf(userId))[0]!.name).toBe("Shop iPad");
  });

  it("refuses to finish adding a passkey when the sign-in is older than 15 minutes", async () => {
    const { headers } = await member("pk-stale-verify");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS + 1);
    const response = await h.request("/passkey/verify-registration", { method: "POST", headers, body: { response: {} } });
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("SESSION_NOT_FRESH");
  });

  it("only applies the 15-minute rule to passkeys, not to the rest of the account", async () => {
    const { headers } = await member("pk-scope");
    await h.ageSession(headers, PASSKEY_FRESH_SECONDS + 1);
    // Better Auth's own fresh-session endpoints keep the library default (a day).
    const response = await h.request("/list-sessions", { headers });
    expect(response.status).toBe(200);
  });

  it.each([
    ["longer than 60 characters", "x".repeat(61)],
    ["blank", "   "],
  ])("refuses to rename a passkey to a name that is %s", async (_why, name) => {
    const { headers, userId } = await member(`pk-name-${name.length}`);
    const { id } = await h.insertPasskey(userId, "Phone");
    const response = await h.request("/passkey/update-passkey", { method: "POST", headers, body: { id, name } });
    expect(response.status).toBe(400);
    expect((await passkeysOf(userId))[0]!.name).toBe("Phone");
  });

  it("accepts a 60-character name and saves it trimmed", async () => {
    const { headers, userId } = await member("pk-name-ok");
    const { id } = await h.insertPasskey(userId, "Phone");
    const name = "y".repeat(60);
    const response = await h.request("/passkey/update-passkey", { method: "POST", headers, body: { id, name: `  ${name} ` } });
    expect(response.status).toBe(200);
    expect((await passkeysOf(userId))[0]!.name).toBe(name);
  });

  it("refuses to start adding a passkey with a name longer than 60 characters", async () => {
    const { headers } = await member("pk-add-name");
    const response = await h.request(`/passkey/generate-register-options?name=${"z".repeat(61)}`, { headers });
    expect(response.status).toBe(400);
  });

  it("does not let one person remove or rename another person's passkey", async () => {
    const victim = await member("pk-victim");
    const other = await member("pk-other");
    const { id } = await h.insertPasskey(victim.userId, "Victim's key");

    const remove = await h.request("/passkey/delete-passkey", { method: "POST", headers: other.headers, body: { id } });
    const rename = await h.request("/passkey/update-passkey", {
      method: "POST",
      headers: other.headers,
      body: { id, name: "Mine now" },
    });

    expect(remove.status).toBeGreaterThanOrEqual(400);
    expect(rename.status).toBeGreaterThanOrEqual(400);
    const rows = await passkeysOf(victim.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Victim's key");
  });

  it("deletes a person's passkeys when the account is deleted", async () => {
    const { userId } = await member("pk-cascade");
    await h.insertPasskey(userId, "Gone soon");
    await h.db.delete(schema.users).where(eq(schema.users.id, userId));
    expect(await passkeysOf(userId)).toHaveLength(0);
  });

  it("offers sign-in options without a session", async () => {
    const response = await h.request("/passkey/generate-authenticate-options");
    expect(response.status).toBe(200);
    expect((await response.json()).rpId).toBe("localhost");
  });
});
