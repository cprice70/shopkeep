/** Paths reachable without a session cookie. Webhooks and cron authenticate themselves. */
export const PUBLIC_PREFIXES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/accept-invitation",
  // The code screen: a password was accepted but there is no session yet.
  "/second-step",
  "/api/auth",
  "/api/webhooks",
  "/api/cron",
] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Where an owner who must set the authenticator app up is sent. Needs a session, so it is not a public prefix. */
export const SETUP_PATH = "/account-setup";

const BASE = "http://n.invalid";

/** Only follow same-site relative paths from ?next=, never another origin. */
export function safeNext(next: string | string[] | null | undefined, fallback = "/dashboard"): string {
  const value = Array.isArray(next) ? next[0] : next;
  if (!value || !value.startsWith("/") || /[\u0000-\u0020\u007F\\]/.test(value)) return fallback;
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
