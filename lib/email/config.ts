import { logTransport, resendTransport, smtpTransport } from "./transports";
import type { EmailTransport } from "./types";

/**
 * Resend when RESEND_API_KEY is set, SMTP when SMTP_URL is set, otherwise log.
 */
export function emailTransportFromEnv(env: Record<string, string | undefined> = process.env): EmailTransport {
  const { RESEND_API_KEY, SMTP_URL, EMAIL_FROM, VERCEL_ENV } = env;

  if ((RESEND_API_KEY || SMTP_URL) && !EMAIL_FROM) {
    throw new Error("EMAIL_FROM must be set when RESEND_API_KEY or SMTP_URL is set");
  }
  if (RESEND_API_KEY) return resendTransport({ apiKey: RESEND_API_KEY, from: EMAIL_FROM! });
  if (SMTP_URL) return smtpTransport({ url: SMTP_URL, from: EMAIL_FROM! });
  // Use VERCEL_ENV, not NODE_ENV, so preview deploys, tests and `next build` still get the log transport.
  if (VERCEL_ENV === "production") {
    throw new Error("Email is not configured: set RESEND_API_KEY or SMTP_URL, and EMAIL_FROM");
  }
  return logTransport(undefined, env.VERCEL_ENV !== "production");
}
