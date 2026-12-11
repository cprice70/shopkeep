import { expect, test } from "@playwright/test";
import { fillSignupForm, PASSWORD, signIn, signUpAndOnboard, uniqueEmail } from "./helpers/auth";
import { waitForEmailLink } from "./helpers/mailpit";

test.describe("Authentication", () => {
  test("owner signs up, verifies email, names the business and sees Settings", async ({ page }) => {
    await signUpAndOnboard(page, { email: uniqueEmail("owner"), business: "Owner Shop" });
    await expect(page.locator('a:has-text("Settings")')).toBeVisible();
  });

  test("signup rejects mismatched passwords", async ({ page }) => {
    await page.goto("/signup");
    await fillSignupForm(page, {
      name: "Mismatch",
      email: uniqueEmail("mismatch"),
      confirmPassword: "DifferentPassword123!",
    });
    await expect(page.getByText("Passwords do not match")).toBeVisible();
  });

  test("unverified users are told to verify and can resend the email", async ({ page }) => {
    const email = uniqueEmail("unverified");
    await page.goto("/signup");
    await fillSignupForm(page, { name: "Unverified", email });
    await expect(page.getByText("Check your inbox")).toBeVisible();

    await signIn(page, email);
    await expect(page.getByText("Verify your email before signing in.")).toBeVisible();
    await page.getByRole("button", { name: "Resend verification email" }).click();
    await expect(page.getByText(`Verification email sent to ${email}`)).toBeVisible();
  });

  test("signs out, signs back in, and rejects a wrong password", async ({ page }) => {
    const email = uniqueEmail("returning");
    await signUpAndOnboard(page, { email });

    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.waitForURL("**/login");

    await signIn(page, email, "WrongPassword123!");
    await expect(page.getByText("Invalid email or password")).toBeVisible();

    await signIn(page, email);
    await page.waitForURL("**/dashboard");
  });

  test("resets a forgotten password", async ({ page }) => {
    const email = uniqueEmail("forgetful");
    await signUpAndOnboard(page, { email });
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.waitForURL("**/login");

    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset Password" })).toBeVisible();
    await page.fill('input[name="email"]', email);
    await page.click('button[type="submit"]');
    await expect(page.getByText("If an account exists for that email")).toBeVisible();

    await page.goto(await waitForEmailLink(email, "reset-password"));
    await page.waitForURL("**/reset-password?**");
    await page.fill('input[name="password"]', "BrandNewPassword456!");
    await page.fill('input[name="confirmPassword"]', "BrandNewPassword456!");
    await page.click('button[type="submit"]');

    await expect(page.getByText("Password updated")).toBeVisible();
    await signIn(page, email, "BrandNewPassword456!");
    await page.waitForURL("**/dashboard");
  });

  test("invited staff join through the email link and can't open Settings", async ({ page, browser }) => {
    const ownerEmail = uniqueEmail("inviter");
    const staffEmail = uniqueEmail("staff");
    await signUpAndOnboard(page, { email: ownerEmail, business: "Team Shop" });

    await page.goto("/dashboard/settings");
    await page.fill('input[name="inviteEmail"]', staffEmail);
    await page.getByRole("button", { name: "Send Invitation" }).click();
    await expect(page.getByText(`Invitation sent to ${staffEmail}`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Copy link for ${staffEmail}` })).toBeVisible();

    const staffContext = await browser.newContext();
    const staff = await staffContext.newPage();
    const acceptUrl = await waitForEmailLink(staffEmail, "accept-invitation");

    await staff.goto(acceptUrl);
    await expect(staff.getByRole("heading", { name: "Join Team Shop" })).toBeVisible();
    await staff.getByRole("link", { name: "Create an account" }).click();
    await expect(staff.locator('input[name="email"]')).toHaveValue(staffEmail);
    await fillSignupForm(staff, { name: "Staff Member", password: PASSWORD });
    await expect(staff.getByText("Check your inbox")).toBeVisible();

    await staff.goto(await waitForEmailLink(staffEmail, "verify-email"));
    await staff.waitForURL("**/accept-invitation/**");
    await staff.getByRole("button", { name: "Join Team Shop" }).click();
    await staff.waitForURL("**/dashboard");

    await expect(staff.locator('a:has-text("Settings")')).toHaveCount(0);
    await staff.goto("/dashboard/settings");
    await staff.waitForURL("**/dashboard");

    // Account is about the person, not the business, so staff reach it.
    await staff.goto("/dashboard/account");
    await expect(staff.getByRole("heading", { name: "Security" })).toBeVisible();
    await expect(staff.getByRole("link", { name: "Account" })).toBeVisible();

    await staffContext.close();
  });

  test("API requests without a session get a 401", async ({ request }) => {
    const response = await request.get("/api/products");
    expect(response.status()).toBe(401);
  });
});
