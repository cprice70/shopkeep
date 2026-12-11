import { createHmac, timingSafeEqual } from "crypto";

export const SYNC_SERVICE_SIGNATURE_HEADER = "x-shop-service-signature";
export const SYNC_SERVICE_TIMESTAMP_HEADER = "x-shop-service-timestamp";

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

/**
 * Matches shop-service's own signPayload/verifySignature
 * (src/delivery/signing.ts): HMAC-SHA256 over `${timestamp}.${body}`,
 * base64-encoded, no prefix.
 */
export function verifySyncServiceSignature(input: {
  secret: string;
  body: string;
  signature: string | null;
  timestamp: string | null;
  now: number;
}): boolean {
  if (!input.signature || !input.timestamp) return false;

  const timestampMs = Number(input.timestamp);
  if (!Number.isFinite(timestampMs)) return false;
  if (Math.abs(input.now - timestampMs) > REPLAY_WINDOW_MS) return false;

  const expected = Buffer.from(
    createHmac("sha256", input.secret).update(`${timestampMs}.${input.body}`, "utf8").digest("base64"),
    "utf8"
  );
  const actual = Buffer.from(input.signature, "utf8");

  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}
