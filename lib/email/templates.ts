import type { EmailMessage } from "./types";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Table layout and inline styles: many mail clients ignore <style> and flexbox. */
function layout(input: { heading: string; bodyHtml: string; actionLabel: string; url: string; footer: string }): string {
  const protocol = new URL(input.url).protocol;
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error("Email links must use http or https");
  }
  const url = escapeHtml(input.url);
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f8fafc;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
            <tr><td style="padding:28px 32px 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#64748b;">ShopKeep</td></tr>
            <tr><td style="padding:0 32px;font-size:22px;line-height:1.3;font-weight:bold;">${escapeHtml(input.heading)}</td></tr>
            <tr><td style="padding:12px 32px 24px;font-size:15px;line-height:1.6;">${input.bodyHtml}</td></tr>
            <tr>
              <td style="padding:0 32px 28px;">
                <a href="${url}" style="display:inline-block;background:#7e22ce;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 20px;border-radius:6px;">${escapeHtml(input.actionLabel)}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 28px;font-size:13px;line-height:1.6;color:#64748b;">
                ${escapeHtml(input.footer)} If the button doesn't work, paste this into your browser:<br>
                <a href="${url}" style="color:#7e22ce;word-break:break-all;">${url}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface InvitationEmailInput {
  to: string;
  invitationId: string;
  inviterName: string;
  organizationName: string;
  acceptUrl: string;
  expiresInDays: number;
}

export function invitationEmail(input: InvitationEmailInput): EmailMessage {
  const footer = `This link expires in ${input.expiresInDays} days. If you weren't expecting it, you can ignore this email.`;
  return {
    to: input.to,
    subject: `Join ${input.organizationName} on ShopKeep`,
    text: [
      `${input.inviterName} invited you to join ${input.organizationName} on ShopKeep.`,
      "",
      `Accept the invitation: ${input.acceptUrl}`,
      "",
      footer,
    ].join("\n"),
    html: layout({
      heading: `Join ${input.organizationName}`,
      bodyHtml: `${escapeHtml(input.inviterName)} invited you to join <strong>${escapeHtml(input.organizationName)}</strong> on ShopKeep.`,
      actionLabel: "Accept invitation",
      url: input.acceptUrl,
      footer,
    }),
  };
}

export function verificationEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const footer = "This link expires in 1 hour. If you didn't create a ShopKeep account, you can ignore this email.";
  return {
    to: input.to,
    subject: "Verify your email for ShopKeep",
    text: [`Hi ${input.name},`, "", `Verify your email address: ${input.url}`, "", footer].join("\n"),
    html: layout({
      heading: "Verify your email",
      bodyHtml: `Hi ${escapeHtml(input.name)}, confirm this is your email address to finish setting up ShopKeep.`,
      actionLabel: "Verify email",
      url: input.url,
      footer,
    }),
  };
}

export function passwordResetEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const footer = "This link expires in 1 hour. If you didn't ask to reset your password, you can ignore this email.";
  return {
    to: input.to,
    subject: "Reset your ShopKeep password",
    text: [`Hi ${input.name},`, "", `Reset your password: ${input.url}`, "", footer].join("\n"),
    html: layout({
      heading: "Reset your password",
      bodyHtml: `Hi ${escapeHtml(input.name)}, use the button below to choose a new password.`,
      actionLabel: "Reset password",
      url: input.url,
      footer,
    }),
  };
}

/** When it happened, in UTC so it reads the same whoever opens it. */
const when = (at: Date) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(at) + " UTC";

const NOT_YOU = "If this wasn't you, change your password right away and contact ShopKeep support.";

/** Sent when someone turns their own authenticator app off: the account just got easier to get into. */
export function secondStepTurnedOffEmail(input: { to: string; name: string; accountUrl: string; at: Date }): EmailMessage {
  const what = `The authenticator app was turned off for your ShopKeep account on ${when(input.at)}. Signing in with your password no longer asks for a code.`;
  return {
    to: input.to,
    subject: "Your authenticator app was turned off",
    text: [`Hi ${input.name},`, "", what, "", `Review your account: ${input.accountUrl}`, "", NOT_YOU].join("\n"),
    html: layout({
      heading: "Authenticator app turned off",
      bodyHtml: `Hi ${escapeHtml(input.name)}, ${escapeHtml(what.charAt(0).toLowerCase() + what.slice(1))}`,
      actionLabel: "Review your account",
      url: input.accountUrl,
      footer: NOT_YOU,
    }),
  };
}

/** Sent after the operator's reset script clears someone's authenticator app, backup codes and passkeys. */
export function accountResetEmail(input: { to: string; name: string; loginUrl: string; at: Date }): EmailMessage {
  const what = `ShopKeep support reset the sign-in for your account on ${when(input.at)}. Your authenticator app, backup codes and passkeys were removed and you were signed out everywhere. Your password is unchanged.`;
  return {
    to: input.to,
    subject: "Your ShopKeep sign-in was reset",
    text: [`Hi ${input.name},`, "", what, "", `Sign in: ${input.loginUrl}`, "", NOT_YOU].join("\n"),
    html: layout({
      heading: "Your sign-in was reset",
      bodyHtml: `Hi ${escapeHtml(input.name)}, ${escapeHtml(what)}`,
      actionLabel: "Sign in",
      url: input.loginUrl,
      footer: NOT_YOU,
    }),
  };
}
