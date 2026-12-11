import { createHmac, randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/drizzle/schema";
import { createAuth } from "@/lib/auth/create-auth";
import type { EmailMessage } from "@/lib/email";

export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
export const PASSWORD = "correct-horse-battery";
export const BASE_URL = "http://localhost:3000";

if (process.env.CI && !testDatabaseUrl) {
  throw new Error("Auth integration tests require TEST_DATABASE_URL in CI");
}

/** A real Better Auth instance on the test database with an in-memory outbox. */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** The 6-digit code an authenticator app would show for this setup link at `at` (RFC 6238, SHA-1, 30s). */
export function totpCode(totpURI: string, at: Date = new Date()): string {
  const secret = new URL(totpURI).searchParams.get("secret");
  if (!secret) throw new Error("Setup link has no secret");
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) {
    bits += BASE32.indexOf(char).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at.getTime() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0xf;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(number).padStart(6, "0");
}

/** Cookies kept across requests, like one browser. */
export function cookieJar(initial?: Headers) {
  const cookies = new Map<string, string>();
  const read = (header: string | null) => {
    for (const pair of (header ?? "").split(/;\s*/)) {
      const index = pair.indexOf("=");
      if (index > 0) cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
  };
  read(initial?.get("cookie") ?? null);
  return {
    headers(): Headers {
      return new Headers({ cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join("; ") });
    },
    absorb(response: Response): void {
      for (const line of response.headers.getSetCookie()) {
        const [pair, ...attributes] = line.split(/;\s*/);
        const index = pair!.indexOf("=");
        const name = pair!.slice(0, index);
        const value = pair!.slice(index + 1);
        const expired = attributes.some((a) => /^max-age=0$/i.test(a)) || value === "";
        if (expired) cookies.delete(name);
        else cookies.set(name, value);
      }
    },
    names(): string[] {
      return [...cookies.keys()];
    },
    has(fragment: string): boolean {
      return [...cookies.keys()].some((name) => name.includes(fragment));
    },
  };
}

export function createHarness(options: { rateLimitEnabled?: boolean; requireOwnerSecondStep?: boolean } = {}) {
  const client = postgres(testDatabaseUrl!, { max: 3 });
  const db = drizzle(client, { schema });
  const run = randomUUID().slice(0, 8);
  const outbox: EmailMessage[] = [];
  const pending: Promise<unknown>[] = [];

  const auth = createAuth({
    db,
    baseURL: BASE_URL,
    secret: "integration-test-secret-0123456789abcdef",
    email: {
      name: "log",
      send: async (message) => {
        outbox.push(message);
        return { id: null };
      },
    },
    background: (task) => {
      pending.push(task);
    },
    rateLimitEnabled: options.rateLimitEnabled ?? false,
    requireOwnerSecondStep: options.requireOwnerSecondStep ?? false,
  });

  const email = (name: string) => `${name}+${run}@example.com`;

  async function flushEmails() {
    await Promise.all(pending.splice(0));
  }

  /** The first URL in the most recent email to `to` whose text contains `marker`. */
  function linkFor(to: string, marker: string): string {
    const message = [...outbox].reverse().find((m) => m.to === to && m.text.includes(marker));
    const url = message?.text.match(/https?:\/\/\S+/)?.[0];
    if (!url) throw new Error(`No email to ${to} containing "${marker}"`);
    return url;
  }

  function cookieHeaders(headers: Headers): Headers {
    const token = headers.get("set-cookie")?.match(/(?:^|,\s*)(better-auth\.session_token=[^;]+)/)?.[1];
    if (!token) throw new Error("Response did not set a session cookie");
    return new Headers({ cookie: token });
  }

  async function signIn(address: string, password = PASSWORD): Promise<Headers> {
    const { headers } = await auth.api.signInEmail({
      body: { email: address, password },
      returnHeaders: true,
    });
    return cookieHeaders(headers);
  }

  /** Sign up, follow the verification link, then sign in. Returns cookie headers. */
  async function signUpVerified(address: string, name: string): Promise<Headers> {
    await auth.api.signUpEmail({ body: { email: address, password: PASSWORD, name } });
    await flushEmails();
    const token = new URL(linkFor(address, "verify-email")).searchParams.get("token");
    if (!token) throw new Error("Verification link has no token");
    await auth.api.verifyEmail({ query: { token } });
    return signIn(address);
  }

  async function createOrganization(headers: Headers, name: string) {
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${run}`;
    const organization = await auth.api.createOrganization({ headers, body: { name, slug } });
    if (!organization) throw new Error("createOrganization returned nothing");
    return organization;
  }

  /** Makes the session behind these cookies look like it signed in `seconds` ago. */
  async function ageSession(headers: Headers, seconds: number): Promise<void> {
    const session = await auth.api.getSession({ headers });
    if (!session) throw new Error("No session for these headers");
    await db
      .update(schema.sessions)
      .set({ createdAt: new Date(Date.now() - seconds * 1000) })
      .where(eq(schema.sessions.id, session.session.id));
  }

  /** Inserts a passkey row directly; there is no authenticator in these tests. */
  async function insertPasskey(userId: string, name: string): Promise<{ id: string }> {
    const [row] = await db
      .insert(schema.passkeys)
      .values({
        userId,
        name,
        publicKey: "test-public-key",
        credentialID: randomUUID(),
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
      })
      .returning({ id: schema.passkeys.id });
    return row!;
  }

  /** Calls an auth endpoint over HTTP, the way the browser does. */
  async function request(path: string, init: { method?: string; headers?: Headers; body?: unknown } = {}) {
    const headers = new Headers(init.headers);
    headers.set("origin", BASE_URL);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    return auth.handler(
      new Request(`${BASE_URL}/api/auth${path}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      })
    );
  }

  /**
   * Turns the authenticator app on for the signed-in person, including the first
   * accepted code. Use the returned headers afterwards: the old session is gone.
   */
  async function enableSecondStep(
    headers: Headers
  ): Promise<{ totpURI: string; backupCodes: string[]; headers: Headers }> {
    const started = await request("/two-factor/enable", { method: "POST", headers, body: { password: PASSWORD } });
    if (started.status !== 200) throw new Error(`enable failed: ${started.status} ${await started.text()}`);
    const setup = (await started.json()) as { totpURI: string; backupCodes: string[] };
    const verified = await request("/two-factor/verify-totp", {
      method: "POST",
      headers,
      body: { code: totpCode(setup.totpURI) },
    });
    if (verified.status !== 200) throw new Error(`first code refused: ${verified.status} ${await verified.text()}`);
    // Accepting the first code replaces the session, as it does in a browser.
    const jar = cookieJar(headers);
    jar.absorb(verified);
    return { ...setup, headers: jar.headers() };
  }

  async function cleanup() {
    await db.delete(schema.organizations).where(like(schema.organizations.slug, `%-${run}`));
    await db.delete(schema.users).where(like(schema.users.email, `%+${run}@example.com`));
    await client.end();
  }

  return {
    auth,
    db,
    outbox,
    email,
    flushEmails,
    linkFor,
    signIn,
    signUpVerified,
    createOrganization,
    ageSession,
    insertPasskey,
    request,
    enableSecondStep,
    cleanup,
  };
}
