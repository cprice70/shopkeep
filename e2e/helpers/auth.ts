import { expect, type Page } from "@playwright/test";
import { waitForEmailLink } from "./mailpit";

export const PASSWORD = "TestPassword123!";

export function uniqueEmail(prefix = "test"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function fillSignupForm(page: Page, input: { name: string; email?: string; password?: string; confirmPassword?: string }) {
  const password = input.password ?? PASSWORD;
  await page.fill('input[name="name"]', input.name);
  if (input.email) await page.fill('input[name="email"]', input.email);
  await page.fill('input[name="password"]', password);
  await page.fill('input[name="confirmPassword"]', input.confirmPassword ?? password);
  await page.click('button[type="submit"]');
}

/** Sign up and follow the verification link. The page ends wherever the callback URL leads. */
export async function signUpAndVerify(page: Page, input: { email: string; name: string }) {
  await page.goto("/signup");
  await fillSignupForm(page, { name: input.name, email: input.email });
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await page.goto(await waitForEmailLink(input.email, "verify-email"));
}

/** New owner: sign up, verify, name the business, land on the dashboard. */
export async function signUpAndOnboard(page: Page, input: { email: string; name?: string; business?: string }) {
  await signUpAndVerify(page, { email: input.email, name: input.name ?? "Test Owner" });
  await page.waitForURL("**/onboarding");
  await page.fill('input[name="businessName"]', input.business ?? "Test Shop");
  await page.click('button[type="submit"]');
  await page.waitForURL("**/dashboard");
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
}
