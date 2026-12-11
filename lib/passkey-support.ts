/** Longest name a person can give a passkey. */
export const MAX_PASSKEY_NAME = 60;

/** Whether this browser can create or use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";
}

/**
 * A starting name for a new passkey, from the device it's being created on.
 * Order matters: iPad and iPhone user agents mention Mac OS X, Android and
 * ChromeOS ones mention Linux.
 */
export function suggestPasskeyName(userAgent: string): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return "Android phone";
  if (/CrOS/.test(userAgent)) return "Chromebook";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "Mac";
  if (/Windows/.test(userAgent)) return "Windows PC";
  if (/Linux/.test(userAgent)) return "Linux computer";
  return "Passkey";
}

/** The name as it should be saved, or null when it's blank or too long. */
export function cleanPasskeyName(input: string): string | null {
  const name = input.trim();
  return name.length > 0 && name.length <= MAX_PASSKEY_NAME ? name : null;
}

/**
 * Codes the passkey client reports when the browser prompt was dismissed, timed
 * out, or was replaced by a newer prompt. The client labels every browser-side
 * failure "Auth cancelled"; only these two actually are.
 */
const CANCEL_CODES = new Set(["ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY", "ERROR_CEREMONY_ABORTED"]);

/**
 * True when a passkey prompt ended without a passkey and without a real fault:
 * the person dismissed it, it timed out, the app replaced it, or the browser
 * declined to show it. The browser doesn't say which, so callers that were
 * asked for a prompt should still tell the person nothing was used.
 */
export function isPasskeyCancel(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === "NotAllowedError" || name === "AbortError" || (typeof code === "string" && CANCEL_CODES.has(code));
}
