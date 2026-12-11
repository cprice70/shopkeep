export interface AuthEnvConfig {
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
}

const MIN_SECRET_LENGTH = 32;

/**
 * Reads Better Auth settings from the environment. Vercel preview deployments
 * are served from generated hostnames, so those are trusted as origins and the
 * branch URL stands in for BETTER_AUTH_URL when it isn't set.
 */
export function authConfigFromEnv(env: Record<string, string | undefined> = process.env): AuthEnvConfig {
  const isPreview = env.VERCEL_ENV === "preview";

  const baseURL =
    env.BETTER_AUTH_URL ||
    (isPreview && env.VERCEL_BRANCH_URL ? `https://${env.VERCEL_BRANCH_URL}` : undefined);
  if (!baseURL) throw new Error("BETTER_AUTH_URL environment variable is not set");

  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET environment variable is not set");
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }

  const trustedOrigins = isPreview
    ? [...new Set([env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean).map((host) => `https://${host}`))]
    : [];

  return { baseURL, secret, trustedOrigins };
}
