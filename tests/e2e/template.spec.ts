import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`tpl-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Wear");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Wear");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
}

test("merchant previews, applies and rolls back the Apparel template; planned stays Planned", async ({ page }, testInfo) => {
  await signUpAndCreateStore(page);
  await page.getByTestId("template-link").click();
  await expect(page).toHaveURL(/\/template$/);
  await expect(page.getByTestId("active-template")).toHaveText("Base store");
  await expect(page.getByTestId("current-version")).toHaveText("Version 1");

  // Unbuilt capabilities are labelled Planned, never Enabled.
  await expect(page.getByTestId("cap-exchange_first_returns")).toContainText("Planned");
  await expect(page.getByTestId("cap-exchange_first_returns")).not.toContainText("Enabled");
  await expect(page.getByTestId("cap-catalogue")).toContainText("Enabled");
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-template-start.png`, fullPage: true });

  // Preview writes nothing.
  await page.getByTestId("preview-apparel-fashion").click();
  await expect(page.getByTestId("preview")).toBeVisible();
  await expect(page.getByTestId("preview-counts")).toContainText("Nothing has been changed yet");
  await expect(page.getByTestId("preview")).toContainText("Ethnic wear");
  await expect(page.getByTestId("preview")).toContainText("Shipping fees and tax rates are never changed by a template");
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-template-preview.png`, fullPage: true });
  await expect(page.getByTestId("current-version")).toHaveText("Version 1");

  // Apply.
  await page.getByRole("button", { name: "Apply template" }).click();
  await expect(page).toHaveURL(/done=applied/);
  await expect(page.getByText("Template applied as configuration version 2.")).toBeVisible();
  await expect(page.getByTestId("active-template")).toHaveText("Apparel & Fashion");
  await expect(page.getByTestId("current-version")).toHaveText("Version 2");
  await expect(page.getByTestId("version-2")).toContainText("Active");
  await expect(page.getByTestId("cap-variant_options")).toContainText("Enabled");
  await expect(page.getByTestId("cap-pre_orders")).toContainText("Planned");
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-template-applied.png`, fullPage: true });

  // Roll back to version 1 as a new version 3.
  await page.getByTestId("rollback-1").click();
  await expect(page.getByTestId("preview")).toContainText("Restore");
  await page.getByRole("button", { name: "Restore version 1" }).click();
  await expect(page.getByText("Configuration restored as version 3.")).toBeVisible();
  await expect(page.getByTestId("active-template")).toHaveText("Base store");
  await expect(page.getByTestId("current-version")).toHaveText("Version 3");
  await expect(page.getByTestId("version-1")).toBeVisible();
  await expect(page.getByTestId("version-2")).toBeVisible();
  await expect(page.getByTestId("cap-variant_options")).toContainText("Off");
});
