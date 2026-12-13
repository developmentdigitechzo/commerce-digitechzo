import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`brand-${uid()}@example.test`);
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

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("merchant saves a brand profile, sees it after reload, and restores an older version", async ({ page }, testInfo) => {
  await page.setViewportSize(testInfo.project.name === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await signUpAndCreateStore(page);
  await page.getByTestId("brand-link").click();
  await expect(page).toHaveURL(/\/brand$/);
  await expect(page.getByTestId("privacy-note")).toContainText("Used by AI only after you approve");
  await expect(page.getByTestId("privacy-note")).toContainText("AI never sees other merchants");
  await expect(page.getByTestId("completeness")).toContainText("0% complete");
  await expect(page.getByTestId("save-status")).toHaveText("Not saved yet");
  await expect(page.getByTestId("version-history")).toContainText("Your first save creates version 1");
  expect(await noOverflow(page)).toBe(true);

  // Fill the main fields.
  await page.getByLabel("Brand name").fill("Aurora Wear");
  await page.getByLabel("What do you sell?").fill("Handmade cotton sarees for everyday wear.");
  await page.getByLabel("Industry", { exact: true }).fill("Clothing");
  await page.getByText("Luxury", { exact: true }).click();
  await page.getByLabel("Who are your customers?").fill("Women aged 25 to 45");
  await page.getByLabel("Language for AI-written text").selectOption("ta");
  await expect(page.getByTestId("save-status")).toHaveText("You have unsaved changes");

  // Chips: add with the button and with Enter (Enter must not submit the form).
  const approved = page.getByTestId("chips-approvedClaims");
  await approved.getByRole("textbox").fill("Free returns within 7 days");
  await approved.getByRole("button", { name: "Add" }).click();
  const prohibited = page.getByTestId("chips-prohibitedClaims");
  await prohibited.getByRole("textbox").fill("guaranteed results");
  await prohibited.getByRole("textbox").press("Enter");
  await expect(prohibited).toContainText("guaranteed results");
  await expect(page.getByTestId("save-status")).toHaveText("You have unsaved changes");

  // Advanced: colours with validation.
  await page.getByText("More options (optional)").click();
  await page.getByRole("button", { name: "Add colour" }).click();
  await page.getByLabel("Colour 1 code").fill("#12");
  await expect(page.getByText("Use six digits after #")).toBeVisible();
  await page.getByLabel("Colour 1 code").fill("#1A2B3C");
  await expect(page.getByText("Use six digits after #")).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-brand-edit.png`, fullPage: true });

  await page.getByRole("button", { name: "Save brand profile" }).click();
  await expect(page.getByText("Saved as version 1.")).toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved");
  await expect(page.getByTestId("brand-version-1")).toContainText("Current");

  // Reload shows the saved data.
  await page.reload();
  await expect(page.getByLabel("Brand name")).toHaveValue("Aurora Wear");
  await expect(page.getByLabel("What do you sell?")).toHaveValue("Handmade cotton sarees for everyday wear.");
  await expect(page.getByLabel("Language for AI-written text")).toHaveValue("ta");
  await expect(page.getByTestId("chips-approvedClaims")).toContainText("Free returns within 7 days");
  await expect(page.getByTestId("chips-prohibitedClaims")).toContainText("guaranteed results");
  await expect(page.getByLabel("Colour 1 code")).toHaveValue("#1a2b3c");
  await expect(page.getByTestId("save-status")).toHaveText("All changes saved");
  await expect(page.getByTestId("completeness")).not.toContainText("0% complete");
  expect(await noOverflow(page)).toBe(true);

  // Invalid HTML is rejected with a clear error and keeps the user's input.
  await page.getByLabel("What do you sell?").fill("<script>alert(1)</script>");
  await page.getByRole("button", { name: "Save brand profile" }).click();
  await expect(page.getByText("Plain text only")).toBeVisible();
  await expect(page.getByLabel("What do you sell?")).toHaveValue("<script>alert(1)</script>");

  // Second real save, then restore version 1 as a new version 3.
  await page.getByLabel("What do you sell?").fill("Handmade silk sarees.");
  await page.getByRole("button", { name: "Save brand profile" }).click();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  await expect(page.getByTestId("brand-version-2")).toContainText("Current");
  await page.getByTestId("brand-version-1").getByRole("button", { name: "Restore this version" }).click();
  await expect(page.getByText("Saved as new version 3.")).toBeVisible();
  await expect(page.getByTestId("brand-version-3")).toContainText("Restored from version 1");
  await expect(page.getByLabel("What do you sell?")).toHaveValue("Handmade cotton sarees for everyday wear.");
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-brand-saved.png`, fullPage: true });
  expect(await noOverflow(page)).toBe(true);
});
