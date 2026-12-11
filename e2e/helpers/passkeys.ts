import type { Page } from "@playwright/test";

/**
 * Gives the page a fake built-in authenticator (think Touch ID) that approves
 * every prompt, so passkey flows run without a real device. Chromium only.
 */
export async function addVirtualAuthenticator(page: Page): Promise<{ remove(): Promise<void> }> {
  const client = await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  const { authenticatorId } = await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    async remove() {
      await client.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
    },
  };
}

/** Adds a passkey from the Account page and leaves it saved under `name`. */
export async function addPasskey(page: Page, name: string): Promise<void> {
  await page.goto("/dashboard/account");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  // The new passkey opens for renaming with a suggested name.
  const input = page.getByLabel("Passkey name", { exact: true });
  await input.fill(name);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText(name, { exact: true }).waitFor();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign Out" }).click();
  await page.waitForURL("**/login**");
}
