import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Every aria-describedby token must point at an element that exists. */
const danglingDescribedBy = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    document.querySelectorAll("[aria-describedby]").forEach((el) => {
      for (const id of (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)) {
        if (!document.getElementById(id)) bad.push(`${el.id || el.tagName}->${id}`);
      }
    });
    return bad;
  });

// One test (one sign-up) keeps within the per-IP sign-up rate limit shared by the whole suite.
test("shell keyboard behaviour, field descriptions and credentials command", async ({ page }) => {
  const email = `a11y-${uid()}@example.test`;

  await test.step("form fields only reference hint/error ids that exist", async () => {
    await page.goto("/signup");
    await page.waitForLoadState("networkidle"); // let the form hydrate before submitting
    expect(await danglingDescribedBy(page)).toEqual([]);
    await expect(page.getByLabel("Your name")).not.toHaveAttribute("aria-describedby", /.+/);
    await expect(page.getByLabel("Password")).toHaveAttribute("aria-describedby", "password-hint");

    await page.getByLabel("Your name").fill("Priya Raman");
    await page.getByLabel("Work email").fill(email);
    await page.getByLabel("Business or organization name").fill("Aurora Retail");
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Use at least 10 characters.")).toBeVisible();
    expect(await danglingDescribedBy(page)).toEqual([]);
    await expect(page.getByLabel("Password")).toHaveAttribute("aria-describedby", "password-error");

    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.getByTestId("choose-create").click();
    await page.getByLabel("Store name").fill("Aurora Goods");
    await page.getByRole("button", { name: "Create draft store" }).click();
    await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
    // A full load so the shell (store list in the top bar) reflects the new store.
    await page.goto("/app/stores");
  });

  await test.step("store switcher closes on Escape (focus returns), selection and outside click", async () => {
    const trigger = page.getByRole("button", { name: /Switch store/ });
    const panel = page.getByTestId("store-switcher-panel");

    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Keyboard: open with Enter, pick the store with Tab + Enter, panel closes.
    await trigger.press("Enter");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(panel).toBeHidden();
    await page.waitForLoadState("networkidle"); // the switch action finishes and re-renders the shell

    await trigger.click();
    await expect(panel).toBeVisible();
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await expect(panel).toBeHidden();
  });

  await test.step("drawer traps focus, makes the background inert and restores focus (below lg only)", async () => {
    const open = page.getByRole("button", { name: "Open navigation" });
    if (!(await open.isVisible())) return;

    await open.click();
    const dialog = page.getByRole("dialog", { name: "Navigation" });
    await expect(dialog).toBeVisible();
    const insideDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

    expect(await page.evaluate(() => document.querySelector("main")?.closest("[inert]") !== null)).toBe(true);
    expect(await insideDialog()).toBe(true);

    // Tab / Shift+Tab far more times than there are controls: focus never leaves the dialog.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await insideDialog(), `forward tab #${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await insideDialog(), `backward tab #${i + 1}`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
    expect(await page.evaluate(() => document.querySelector("[inert]") !== null)).toBe(false);
  });

  await test.step("credentials test command always includes a host", async () => {
    await page.goto("/app/onboarding/connect");
    await page.getByLabel("Store name").fill("Aurora Online");
    await page.getByLabel("Website address").fill("https://aurora.example.com");
    await page.getByRole("button", { name: "Create connection" }).click();
    await expect(page.getByTestId("secret")).toBeVisible();
    await expect(page.locator("pre")).toContainText(/curl -X POST https?:\/\/[^/\s]+\/api\/v1\/events/);
  });
});
