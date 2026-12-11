import { expect, test } from "@playwright/test";
import { signIn, signUpAndOnboard, uniqueEmail } from "./helpers/auth";
import { addPasskey, addVirtualAuthenticator, signOut } from "./helpers/passkeys";

test.describe("Passkeys", () => {
  test("add a passkey, sign out, sign in with it", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await signUpAndOnboard(page, { email: uniqueEmail("passkey") });

    await addPasskey(page, "Test laptop");
    await signOut(page);

    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
  });

  test("rename and remove a passkey", async ({ page }) => {
    await addVirtualAuthenticator(page);
    await signUpAndOnboard(page, { email: uniqueEmail("passkey-edit") });
    await addPasskey(page, "Test laptop");

    await page.getByRole("button", { name: "Rename Test laptop" }).click();
    await page.getByLabel("Passkey name", { exact: true }).fill("Shop iPad");
    await page.getByRole("button", { name: "Save" }).click();
    await page.reload();
    await expect(page.getByText("Shop iPad", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Remove Shop iPad" }).click();
    await page.getByRole("button", { name: "Remove passkey" }).click();
    await expect(page.getByText("You haven't added a passkey yet.")).toBeVisible();
  });

  test("a removed passkey no longer signs in, and the password still does", async ({ page }) => {
    const email = uniqueEmail("passkey-removed");
    await addVirtualAuthenticator(page);
    await signUpAndOnboard(page, { email });
    await addPasskey(page, "Test laptop");

    await page.getByRole("button", { name: "Remove Test laptop" }).click();
    await page.getByRole("button", { name: "Remove passkey" }).click();
    await expect(page.getByText("You haven't added a passkey yet.")).toBeVisible();
    await signOut(page);

    // The authenticator still holds the passkey; the account no longer accepts it.
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page.getByText("That passkey is no longer registered to an account.")).toBeVisible();

    await signIn(page, email);
    await page.waitForURL("**/dashboard");
  });
});
