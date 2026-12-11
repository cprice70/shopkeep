/** A code as typed, without the spaces and dashes people and apps add for readability. */
export function cleanCode(input: string): string {
  return input.replace(/[\s-]/g, "");
}

/** Whether this is a 6-digit authenticator-app code once cleaned. */
export function isAuthenticatorCode(input: string): boolean {
  return /^\d{6}$/.test(cleanCode(input));
}

/**
 * Whether a password sign-in is waiting for its code in this browser. Better
 * Auth marks that with a short-lived cookie; without it the code screen can
 * only fail, so the page sends the person back to sign in instead.
 */
export function hasPendingSecondStep(cookieNames: string[]): boolean {
  return cookieNames.some((name) => name.endsWith("two_factor"));
}
