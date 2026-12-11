import { timingSafeEqual } from "crypto";

/**
 * True when the request carries "Authorization: Bearer <secret>", which is how
 * Vercel Cron identifies itself. Compared in constant time so response timing
 * can't be used to guess the secret a byte at a time.
 */
export function isAuthorizedCronRequest(request: Request, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  const actual = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
