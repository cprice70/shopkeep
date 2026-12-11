/**
 * The sign-in link for the reset email, from BETTER_AUTH_URL. Throws a message
 * that names the setting when it can't be used, so the reset script can stop
 * before it changes anything. The value itself is never put in the message.
 */
export function resetLoginUrl(baseURL: string | undefined): string {
  if (!baseURL?.trim()) throw new Error("BETTER_AUTH_URL is not set (needed for the link in the email)");
  let url: URL;
  try {
    url = new URL("/login", baseURL.trim());
  } catch {
    url = new URL("invalid:");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("BETTER_AUTH_URL is not a valid http(s) address (needed for the link in the email)");
  }
  return url.toString();
}
