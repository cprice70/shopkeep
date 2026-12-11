import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { PASSWORD } from "./auth";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** The 6-digit code an authenticator app would show right now for this setup key (RFC 6238). */
export function codeFor(secret: string, at: Date = new Date()): string {
  let bits = "";
  for (const char of secret.replace(/\s/g, "").toUpperCase()) {
    bits += BASE32.indexOf(char).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at.getTime() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/**
 * Goes through the setup steps wherever they are showing (Account page or owner
 * setup): password, read the key shown as text, enter a code, collect the
 * backup codes, Done.
 */
export async function completeAuthenticatorSetup(page: Page): Promise<{ secret: string; backupCodes: string[] }> {
  await page.getByLabel("Your password").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();

  const secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
  await page.getByLabel("6-digit code").fill(codeFor(secret));
  await page.getByRole("button", { name: "Turn on" }).click();

  await expect(page.getByText("The authenticator app is on.")).toBeVisible();
  const backupCodes = await page.locator("ul.font-mono li").allInnerTexts();
  await page.getByRole("button", { name: "Done" }).click();
  return { secret, backupCodes };
}

/** Turns the authenticator app on from the Account page. */
export async function turnOnAuthenticator(page: Page): Promise<{ secret: string; backupCodes: string[] }> {
  await page.goto("/dashboard/account");
  await page.getByRole("button", { name: "Turn on" }).click();
  const setup = await completeAuthenticatorSetup(page);
  await expect(page.getByText("On", { exact: true })).toBeVisible();
  return setup;
}

/** Password sign-in for an account that needs a code; ends on the code screen. */
export async function signInToCodeScreen(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/second-step**");
}

export async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Continue" }).click();
}
