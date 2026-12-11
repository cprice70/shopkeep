import { describe, it, expect } from "vitest";
import { createHmac } from "crypto";
import { verifySyncServiceSignature } from "@/lib/sync-service-signature";

const SECRET = "test-signing-secret";

function sign(body: string, timestamp: number): string {
  return createHmac("sha256", SECRET).update(`${timestamp}.${body}`, "utf8").digest("base64");
}

describe("verifySyncServiceSignature", () => {
  it("accepts a correctly signed, fresh payload", () => {
    const now = 1_790_000_000_000;
    const body = '{"remote_tenant_id":"org-1"}';
    const signature = sign(body, now);

    expect(
      verifySyncServiceSignature({ secret: SECRET, body, signature, timestamp: String(now), now })
    ).toBe(true);
  });

  it("rejects a wrong signature", () => {
    const now = 1_790_000_000_000;
    const body = '{"remote_tenant_id":"org-1"}';

    expect(
      verifySyncServiceSignature({ secret: SECRET, body, signature: "not-the-real-signature", timestamp: String(now), now })
    ).toBe(false);
  });

  it("rejects a signature computed with the wrong secret", () => {
    const now = 1_790_000_000_000;
    const body = '{"remote_tenant_id":"org-1"}';
    const signature = createHmac("sha256", "wrong-secret").update(`${now}.${body}`, "utf8").digest("base64");

    expect(
      verifySyncServiceSignature({ secret: SECRET, body, signature, timestamp: String(now), now })
    ).toBe(false);
  });

  it("rejects a timestamp more than 5 minutes old", () => {
    const now = 1_790_000_000_000;
    const timestamp = now - 6 * 60 * 1000;
    const body = '{"remote_tenant_id":"org-1"}';
    const signature = sign(body, timestamp);

    expect(
      verifySyncServiceSignature({ secret: SECRET, body, signature, timestamp: String(timestamp), now })
    ).toBe(false);
  });

  it("rejects a timestamp more than 5 minutes in the future", () => {
    const now = 1_790_000_000_000;
    const timestamp = now + 6 * 60 * 1000;
    const body = '{"remote_tenant_id":"org-1"}';
    const signature = sign(body, timestamp);

    expect(
      verifySyncServiceSignature({ secret: SECRET, body, signature, timestamp: String(timestamp), now })
    ).toBe(false);
  });

  it("rejects a missing signature header", () => {
    expect(
      verifySyncServiceSignature({ secret: SECRET, body: "{}", signature: null, timestamp: "1790000000000", now: 1_790_000_000_000 })
    ).toBe(false);
  });

  it("rejects a missing timestamp header", () => {
    expect(
      verifySyncServiceSignature({ secret: SECRET, body: "{}", signature: "sig", timestamp: null, now: 1_790_000_000_000 })
    ).toBe(false);
  });

  it("rejects a non-numeric timestamp header", () => {
    expect(
      verifySyncServiceSignature({ secret: SECRET, body: "{}", signature: "sig", timestamp: "not-a-number", now: 1_790_000_000_000 })
    ).toBe(false);
  });
});
