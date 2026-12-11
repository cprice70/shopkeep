import nodemailer from "nodemailer";
import { EmailDeliveryError, type EmailMessage, type EmailTransport, type SendResult } from "./types";

export interface ResendOptions {
  apiKey: string;
  from: string;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

/** Resend REST API (https://resend.com/docs/api-reference/emails/send-email). */
export function resendTransport(options: ResendOptions): EmailTransport {
  const doFetch = options.fetch ?? fetch;

  return {
    name: "resend",
    async send(message: EmailMessage): Promise<SendResult> {
      let response: Response;
      try {
        response = await doFetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            authorization: `Bearer ${options.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            from: options.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            ...(message.html ? { html: message.html } : {}),
          }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (cause) {
        throw new EmailDeliveryError("Couldn't reach Resend", "resend", undefined, { cause });
      }

      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const detail =
          body && typeof body === "object" && "message" in body && typeof body.message === "string"
            ? body.message
            : response.statusText;
        throw new EmailDeliveryError(`Resend rejected the email (${response.status}): ${detail}`, "resend", response.status);
      }

      const id = body && typeof body === "object" && "id" in body && typeof body.id === "string" ? body.id : null;
      return { id };
    },
  };
}

/**
 * Nodemailer options from an smtp:// or smtps:// URL, with short timeouts so an
 * unreachable server fails in seconds instead of minutes.
 */
export function smtpOptionsFromUrl(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // The native TypeError carries the password in its `.input`, so throw a clean one instead.
    throw new Error("SMTP_URL is not a valid URL");
  }
  const secure = parsed.protocol === "smtps:";
  if (!secure && parsed.protocol !== "smtp:") {
    throw new Error("SMTP_URL must start with smtp:// or smtps://");
  }
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : secure ? 465 : 587,
    secure,
    auth: parsed.username
      ? { user: decodeURIComponent(parsed.username), pass: decodeURIComponent(parsed.password) }
      : undefined,
    // Credentials must never go over plaintext SMTP to a remote host.
    requireTLS: !secure && !["localhost", "127.0.0.1", "::1"].includes(parsed.hostname),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  };
}

/** Any SMTP server. Locally this is Mailpit. */
export function smtpTransport(options: { url: string; from: string }): EmailTransport {
  const transporter = nodemailer.createTransport(smtpOptionsFromUrl(options.url));
  return {
    name: "smtp",
    async send(message: EmailMessage): Promise<SendResult> {
      try {
        const info = await transporter.sendMail({
          from: options.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });
        return { id: info.messageId ?? null };
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        throw new EmailDeliveryError(`SMTP send failed: ${detail}`, "smtp", undefined, { cause });
      }
    },
  };
}

/**
 * Logs messages instead of sending them. Used when no email is configured.
 * Bodies contain password-reset and verification links, so they're only logged
 * when includeBody is true (the local-dev default).
 */
export function logTransport(
  write: (line: string) => void = console.warn,
  includeBody: boolean = process.env.NODE_ENV !== "production"
): EmailTransport {
  return {
    name: "log",
    async send(message: EmailMessage): Promise<SendResult> {
      const line = includeBody
        ? `[email not sent: no transport configured] to=${message.to} subject="${message.subject}"\n${message.text}`
        : `[email not sent: no transport configured] to=${message.to} subject="${message.subject}"`;
      write(line);
      return { id: null };
    },
  };
}
