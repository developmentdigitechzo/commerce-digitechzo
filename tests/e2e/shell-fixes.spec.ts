import { expect, test, type Page } from "@playwright/test";

/** Regressions from the full bug hunt: store on screen, sign-in return, key rotation, unknown pages, address typos. */
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = "correct-horse-battery";

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Shell Tester");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Business or organization name").fill("Shell Shop");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
}

async function createStore(page: Page, name: string) {
  await page.goto("/app/onboarding/create");
  await page.getByLabel("Store name").fill(name);
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  return page.url();
}

test("the header names the store on screen, and the assistant works on that store", async ({ page }) => {
  await signUp(page, `sh-${uid()}@example.test`);
  await createStore(page, "First Shop");
  await expect(page.getByTestId("active-store")).toHaveText("First Shop");
  await createStore(page, "Second Shop");
  await expect(page.getByTestId("active-store")).toHaveText("Second Shop");
  await page.getByRole("button", { name: /Switch store/ }).click();
  await page.getByTestId("store-switcher-panel").getByRole("button", { name: /First Shop/ }).click();
  await expect(page.getByTestId("active-store")).toHaveText("First Shop");
  // Opened from the list, without the switcher.
  await page.goto("/app/stores");
  await page.locator("main").getByRole("link", { name: /Second Shop/ }).first().click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("active-store")).toHaveText("Second Shop");
  await page.goto("/app/assistant");
  await expect(page.getByTestId("active-store")).toHaveText("Second Shop");
  await expect(page.getByTestId("assistant-empty")).toBeVisible(); // the chat is ready for typing
  await page.getByTestId("assistant-input").fill("add product Zed Cap price 500");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("msg-assistant").last()).toContainText("Second Shop");
  // "Start chatting" also works when a conversation exists.
  await page.goto("/app/onboarding");
  await page.getByTestId("choose-chat").click();
  await expect(page.getByTestId("msg-user").last()).toHaveText("Create my store");
  await expect(page).toHaveURL(/\/app\/assistant$/);
});

test("sign-in returns to the page that was asked for; unknown app pages stay inside the app", async ({ page, context }) => {
  const email = `nx-${uid()}@example.test`;
  await signUp(page, email);
  await context.clearCookies();
  await page.goto("/app/team");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fteam$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/app\/team$/);
  const res = await page.goto("/app/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("workspace-name")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Back to stores" })).toBeVisible();
});

test("a website address typo is explained; replacing the key asks first", async ({ page }) => {
  await signUp(page, `cn-${uid()}@example.test`);
  await page.goto("/app/onboarding/connect");
  await page.getByLabel("Store name").fill("Typo Site");
  await page.getByLabel(/Website/).fill("shop");
  await page.getByRole("button", { name: /Connect|Create/ }).last().click();
  await expect(page.getByText("Enter the full website address")).toBeVisible();
  await page.getByLabel(/Website/).fill("www.typo-site.example");
  await page.getByRole("button", { name: /Connect|Create/ }).last().click();
  await expect(page.getByText(/dtz_sk_/).first()).toBeVisible();
  await page.goto("/app/stores");
  await page.locator("main").getByRole("link", { name: /Typo Site/ }).first().click();
  await page.getByRole("button", { name: "Rotate server key" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("New key issued")).toHaveCount(0);
  await page.getByRole("button", { name: "Rotate server key" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Replace key" }).click();
  await expect(page.getByText("New key issued")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("two tabs: the assistant works on the store shown in its own tab, and every menu names that store", async ({ page, context, isMobile }) => {
  await signUp(page, `tw-${uid()}@example.test`);
  const alpha = await createStore(page, "Alpha Shop");
  await createStore(page, "Beta Shop");
  const other = await context.newPage();
  await page.goto(alpha);
  await other.goto("/app/stores");
  await other.locator("main").getByRole("link", { name: /Beta Shop/ }).first().click();
  await expect(other.getByTestId("active-store")).toHaveText("Beta Shop"); // the shared session now points at Beta
  if (isMobile) {
    await page.getByRole("button", { name: /open (menu|navigation)/i }).click();
    await expect(page.getByRole("dialog").getByText("Alpha Shop").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("navigation", { name: "Quick navigation" }).getByRole("link", { name: "Assistant" }).click();
  } else await page.getByTestId("assistant-launcher").click();
  await expect(page.getByTestId("assistant-store")).toContainText("Alpha Shop");
  await expect(page.getByTestId("assistant-empty")).toBeVisible();
  await page.getByTestId("assistant-input").fill("add product Zed Cap price 500");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("msg-assistant").last()).toContainText("Alpha Shop");
  const foreign = await page.evaluate(async () => (await fetch("/api/app/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "add product X price 5", storeId: crypto.randomUUID() }) })).status);
  expect(foreign).toBe(404);
  if (isMobile) return;
  // A store made in the side panel is the one the next message is about.
  await page.goto(alpha);
  await page.getByTestId("assistant-launcher").click();
  await expect(page.getByTestId("assistant-store")).toContainText("Alpha Shop");
  await page.getByTestId("assistant-input").fill('create a store called "Gamma Shop"');
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("msg-assistant").last()).toContainText("country");
  await page.getByTestId("assistant-input").fill("India");
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("assistant-store")).toContainText("Gamma Shop");
  await expect(page).not.toHaveURL(alpha);
});

test("a tab left on the earlier workspace is stopped after a switch", async ({ page, context }) => {
  await signUp(page, `wg-${uid()}@example.test`);
  await expect(page.getByTestId("workspace-guard")).toBeHidden();
  const other = await context.newPage();
  await other.goto("/pricing"); // a public page: an app page would write its own workspace
  await other.evaluate(() => localStorage.setItem("dtz_workspace", crypto.randomUUID())); // what the other tab writes when it opens another workspace
  await expect(page.getByTestId("workspace-guard")).toBeVisible();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Escape"); // cannot be waved away
  await expect(page.getByTestId("workspace-guard")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/app(\/onboarding)?$/);
  await expect(page.getByTestId("workspace-guard")).toBeHidden();
});
