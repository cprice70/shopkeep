export interface AuthClientError {
  code?: string;
  status?: number;
  message?: string;
  statusText?: string;
}

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Invalid email or password",
  EMAIL_NOT_VERIFIED: "Verify your email before signing in.",
  PASSWORD_TOO_SHORT: "Password must be at least 12 characters",
  INVALID_TOKEN: "This reset link is invalid or has expired.",
  SESSION_NOT_FRESH: "Sign in again to change your passkeys.",
  PASSKEY_NOT_FOUND: "That passkey is no longer registered to an account. Sign in with your password.",
  AUTHENTICATION_FAILED: "Couldn't sign in with that passkey. Try again or use your password.",
  FAILED_TO_VERIFY_REGISTRATION: "Couldn't add that passkey. Try again.",
  INVALID_PASSKEY_NAME: "Enter a name up to 60 characters.",
  INVALID_CODE: "That code didn't work. Check the app and try again.",
  INVALID_BACKUP_CODE: "That backup code didn't work. Each one works once.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Wait 15 minutes and try again.",
  INVALID_TWO_FACTOR_COOKIE: "Sign in with your password again to continue.",
  OWNER_SECOND_STEP_REQUIRED: "Owners must keep this on.",
  INVALID_PASSWORD: "That password isn't right.",
  // Browser-side passkey problems. The client's own message for all of them is "Auth cancelled".
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: "This device already has a passkey for your account.",
  ERROR_INVALID_DOMAIN: "Passkeys aren't available at this web address.",
  ERROR_INVALID_RP_ID: "Passkeys aren't available at this web address.",
};

/** Better Auth client calls resolve to { data, error } instead of throwing. */
export function authErrorMessage(error: AuthClientError | null | undefined, fallback: string): string {
  if (!error) return fallback;
  if (error.status === 429) return "Too many attempts, try again shortly";
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  // An unmapped browser-side passkey code: its message is the misleading "Auth cancelled".
  if (error.code?.startsWith("ERROR_")) return fallback;
  return error.message || fallback;
}
