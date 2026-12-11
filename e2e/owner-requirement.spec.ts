import { expect, test } from "@playwright/test";
import { signUpAndVerify, uniqueEmail } from "./helpers/auth";
import { completeAuthenticatorSetup } from "./helpers/second-step";

/**
 * Needs the app running with REQUIRE_OWNER_SECOND_STEP=true, which would break
 * every other spec (their owners never set an authenticator app up). Run it on
 * its own, with no dev server already running:
 *
 *   REQUIRE_OWNER_SECOND_STEP=true npx playwright test e2e/owner-requirement.spec.ts
 */
test.describe("Owners must have the authenticator app", () => {
  test.skip(process.env.REQUIRE_OWNER_SECOND_STEP !== "true", "run with REQUIRE_OWNER_SECOND_STEP=true");

  async function newOwnerAtSetup(page: import("@playwright/test").Page) {
    await signUpAndVerify(page, { email: uniqueEmail("required-owner"), name: "Required Owner" });
    await page.waitForURL("**/onboarding");
    await page.fill('input[name="businessName"]', "Required Shop");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/account-setup");
    await expect(page.getByRole("heading", { name: "Protect your business" })).toBeVisible();
  }

  test("a new owner is sent to setup after onboarding and reaches the dashboard when done", async ({ page }) => {
    await newOwnerAtSetup(page);

    await completeAuthenticatorSetup(page);
    await expect(page.getByText("You're protected.")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL("**/dashboard");

    // And they can't turn it back off.
    await page.goto("/dashboard/account");
    await expect(page.getByText("Owners must keep this on.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Turn off" })).toHaveCount(0);
  });

  test("a blocked owner can't reach pages or the API, and can still sign out", async ({ page }) => {
    await newOwnerAtSetup(page);

    await page.goto("/dashboard/orders");
    await page.waitForURL("**/account-setup");
    await page.goto("/dashboard/account");
    await page.waitForURL("**/account-setup");

    const response = await page.request.get("/api/products");
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe("SECOND_STEP_REQUIRED");

    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.waitForURL("**/login**");
  });
});
