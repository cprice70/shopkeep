import { expect, test } from "@playwright/test";
import { PASSWORD, signUpAndOnboard, uniqueEmail } from "./helpers/auth";
import { addPasskey, addVirtualAuthenticator, signOut } from "./helpers/passkeys";
import { codeFor, enterCode, signInToCodeScreen, turnOnAuthenticator } from "./helpers/second-step";

test.describe("Second sign-in step", () => {
  test("turn on the authenticator app, then sign in with password and code", async ({ page }) => {
    const email = uniqueEmail("second-step");
    await signUpAndOnboard(page, { email });
    const { secret, backupCodes } = await turnOnAuthenticator(page);
    expect(backupCodes).toHaveLength(10);
    await signOut(page);

    await signInToCodeScreen(page, email);
    // Typed the way an app displays it.
    const code = codeFor(secret);
    await enterCode(page, `${code.slice(0, 3)} ${code.slice(3)}`);
    await page.waitForURL("**/dashboard");
  });

  test("a wrong code is refused and a right one then works", async ({ page }) => {
    const email = uniqueEmail("second-step-wrong");
    await signUpAndOnboard(page, { email });
    const { secret } = await turnOnAuthenticator(page);
    await signOut(page);

    await signInToCodeScreen(page, email);
    const right = codeFor(secret);
    await enterCode(page, right === "000000" ? "111111" : "000000");
    await expect(page.getByText("That code didn't work. Check the app and try again.")).toBeVisible();
    await expect(page.getByLabel("6-digit code")).toBeFocused();
    await expect(page.getByLabel("6-digit code")).toHaveValue("");

    await enterCode(page, codeFor(secret));
    await page.waitForURL("**/dashboard");
  });

  test("sign in with a backup code, and it can't be used twice", async ({ page }) => {
    const email = uniqueEmail("second-step-backup");
    await signUpAndOnboard(page, { email });
    const { backupCodes } = await turnOnAuthenticator(page);
    await signOut(page);

    const useBackupCode = async () => {
      await signInToCodeScreen(page, email);
      await page.getByRole("button", { name: "Use a backup code instead" }).click();
      await page.getByLabel("Backup code").fill(backupCodes[0]!);
      await page.getByRole("button", { name: "Continue" }).click();
    };

    await useBackupCode();
    await page.waitForURL("**/dashboard");
    await signOut(page);

    await useBackupCode();
    await expect(page.getByText("That backup code didn't work. Each one works once.")).toBeVisible();
  });

  test("trusting the device skips the code next time", async ({ page }) => {
    const email = uniqueEmail("second-step-trust");
    await signUpAndOnboard(page, { email });
    const { secret } = await turnOnAuthenticator(page);
    await signOut(page);

    await signInToCodeScreen(page, email);
    await page.getByLabel("Trust this device for 30 days").check();
    await enterCode(page, codeFor(secret));
    await page.waitForURL("**/dashboard");
    await signOut(page);

    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/dashboard");
  });

  test("a passkey sign-in is not asked for a code", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await signUpAndOnboard(page, { email: uniqueEmail("second-step-passkey") });
    await turnOnAuthenticator(page);
    await addPasskey(page, "Test laptop");
    await signOut(page);

    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await page.waitForURL("**/dashboard");
    // Signed in for real, not parked on the code screen.
    await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
    expect(page.url()).not.toContain("second-step");
  });

  test("turn it off with the password, and password sign-in stops asking for a code", async ({ page }) => {
    const email = uniqueEmail("second-step-off");
    await signUpAndOnboard(page, { email });
    await turnOnAuthenticator(page);

    await page.getByRole("button", { name: "Turn off" }).click();
    await page.getByLabel("Your password").fill(PASSWORD);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("Off", { exact: true })).toBeVisible();
    await signOut(page);

    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/dashboard");
  });

  test("opening the code screen without a password sign-in goes back to sign in with a note", async ({ page }) => {
    await page.goto("/second-step?next=/dashboard/orders");
    await page.waitForURL("**/login**");
    await expect(page.getByText("Sign in with your password again to continue.")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("next")).toBe("/dashboard/orders");
  });
});
