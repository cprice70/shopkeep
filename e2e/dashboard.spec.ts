import { test, expect } from "@playwright/test";
import { signUpAndOnboard, uniqueEmail } from "./helpers/auth";

const BASE_URL = "http://localhost:3000";

function generateSKU() {
  return `SKU-${Math.random().toString(36).substr(2, 8).toUpperCase()}`;
}

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await signUpAndOnboard(page, { email: uniqueEmail("dashboard") });
  });

  test("should lead with what to ship", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.getByRole("heading", { level: 1 })).toContainText("To ship:");
    await expect(page.getByRole("heading", { name: "Needed to fill orders" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Orders waiting" })).toBeVisible();
  });

  test("should narrow orders waiting to those due by tomorrow", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await page.getByRole("button", { name: /^Due by tomorrow/ }).click();

    await expect(page.getByText("Nothing due by tomorrow")).toBeVisible();
    await expect(page.getByRole("link", { name: "View all orders" })).toHaveAttribute("href", /\?due=tomorrow$/);
  });

  test("should display the secondary shop numbers", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.getByRole("heading", { name: "Shop at a glance" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Low stock parts" })).toBeVisible();
  });

  test("should add a product and list it", async ({ page }) => {
    const sku = generateSKU();
    await page.goto(`${BASE_URL}/dashboard/products`);
    await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();

    await page.getByRole("link", { name: "Add product" }).first().click();
    await page.getByLabel("Product name").fill("Test Product");
    await page.getByLabel("SKU").fill(sku);
    await page.getByRole("button", { name: "Add product" }).click();

    await expect(page.getByRole("link", { name: "Test Product" })).toBeVisible();
    await expect(page.getByText(sku)).toBeVisible();
  });

  test("should ask before deleting a product", async ({ page }) => {
    const sku = generateSKU();
    await page.goto(`${BASE_URL}/dashboard/products/create`);
    await page.getByLabel("Product name").fill("Doomed Product");
    await page.getByLabel("SKU").fill(sku);
    await page.getByRole("button", { name: "Add product" }).click();

    await page.getByRole("row", { name: /Doomed Product/ }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog", { name: "Delete Doomed Product?" })).toBeVisible();
    await page.getByRole("button", { name: "Delete product" }).click();

    await expect(page.getByText(sku)).toHaveCount(0);
  });

  test("should add a part and update its stock", async ({ page }) => {
    const sku = generateSKU();
    await page.goto(`${BASE_URL}/dashboard/inventory`);
    await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();

    await page.getByRole("link", { name: "Add part" }).first().click();
    await page.getByLabel("Part name").fill("Stock Test Part");
    await page.getByLabel("SKU").fill(sku);
    await page.getByLabel("Quantity on hand").fill("100");
    await page.getByRole("button", { name: "Add part" }).click();

    const row = page.getByRole("row", { name: new RegExp(sku) });
    await expect(row).toContainText("100");
    await expect(row).toContainText("In stock");

    await row.getByRole("link", { name: "Update stock" }).click();
    await page.getByLabel("Quantity on hand").fill("0");
    await page.getByRole("button", { name: "Update stock" }).click();

    await expect(page.getByRole("row", { name: new RegExp(sku) })).toContainText("Out of stock");
  });
});
