export interface SecurityHeader {
  key: string;
  value: string;
}

function policy(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * Enforced on every response. Limited to directives that never apply to the
 * app's own scripts, styles or requests, so they can't break a page.
 */
const ENFORCED_POLICY = policy({
  // Nobody may put the app in a frame (clickjacking).
  "frame-ancestors": ["'none'"],
  // An injected <base> tag can't repoint the app's relative URLs.
  "base-uri": ["'self'"],
  // Forms can only post back to the app.
  "form-action": ["'self'"],
  "object-src": ["'none'"],
});

/**
 * The full policy, in report-only mode: browsers log what it would block to the
 * console and block nothing. Move it into ENFORCED_POLICY once it runs clean.
 */
function trialPolicy(isDev: boolean): string {
  return policy({
    "default-src": ["'self'"],
    // Next.js inlines its bootstrap scripts; dropping 'unsafe-inline' needs per-request nonces.
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    // Product descriptions synced from marketplaces can embed images hosted anywhere.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...(isDev ? ["ws:"] : [])],
  });
}

/** Response headers for every route. Wired up in next.config.ts. */
export function securityHeaders({ isDev }: { isDev: boolean }): SecurityHeader[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    // For browsers that predate frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Content-Security-Policy", value: ENFORCED_POLICY },
    { key: "Content-Security-Policy-Report-Only", value: trialPolicy(isDev) },
    // No includeSubDomains or preload: those commit every subdomain of the site's
    // domain to HTTPS and are slow to undo.
    ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000" }]),
  ];
}
