/**
 * The setup key inside an authenticator-app link, in groups of four so it can
 * be read out and typed by someone who can't scan the QR code.
 */
export function secretFromTotpUri(uri: string): string | null {
  let secret: string | null;
  try {
    secret = new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
  if (!secret) return null;
  return secret.match(/.{1,4}/g)!.join(" ");
}
