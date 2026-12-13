import { expect, test } from "@playwright/test";

test.describe("pricing in the visitor's currency", () => {
  test.use({ locale: "ta-IN" });

  test("India visitor defaults to INR, honest empty state, and can switch currency", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByRole("heading", { name: "Pricing", exact: true })).toBeVisible();
    await expect(page.getByLabel("Currency")).toHaveValue("INR");
    // No approved prices exist yet: nothing may be invented.
    await expect(page.getByText("Pricing will be published soon")).toBeVisible();
    await page.getByLabel("Currency").selectOption("GBP");
    await page.getByRole("button", { name: "Apply" }).click();
    // Wait for the server action to finish (the page confirms the choice) before reloading.
    await expect(page.getByText("You chose this currency.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Currency")).toHaveValue("GBP");
  });

  test("no horizontal overflow on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/pricing");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  });
});
