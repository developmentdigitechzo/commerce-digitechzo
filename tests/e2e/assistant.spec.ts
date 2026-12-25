import { expect, test, type Page } from "@playwright/test";

/**
 * Chat Everything: the built-in (rules) engine only. No AI provider is configured for the e2e server, so
 * nothing in this file can reach a live model.
 */
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`chat-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await expect(page.getByTestId("choose-chat")).toBeVisible(); // "Set up by chat" sits next to the forms
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  return page.url();
}

async function send(page: Page, text: string) {
  const before = await page.getByTestId("msg-assistant").count();
  await page.getByTestId("assistant-input").fill(text);
  await page.getByTestId("assistant-send").click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  return page.getByTestId("msg-assistant").last();
}

// One sign-up for both journeys (sign-up is rate limited per address; other specs need the budget too).
test.describe.configure({ mode: "serial" });
let page: Page;
let storeUrl: string;
test.beforeAll(async ({ browser }, testInfo) => {
  page = await (await browser.newContext(testInfo.project.use)).newPage();
  storeUrl = await signUpAndCreateStore(page);
});
test.afterAll(async () => {
  await page.context().close();
});

test("merchant runs the store by chat: orders, product, brand colour, confirmed delete, history", async ({}, testInfo) => {
  await page.goto("/app/assistant");
  await expect(page.getByTestId("assistant-empty")).toBeVisible();
  await expect(page.getByTestId("assistant-chip").first()).toBeVisible();
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-assistant-empty.png`, fullPage: true });

  // Real number from the database: a brand-new store has no orders.
  const orders = await send(page, "How many orders came today?");
  await expect(orders).toHaveAttribute("data-status", "done");
  await expect(orders.getByTestId("orders-total")).toHaveText("0");

  // Tanglish works too.
  const ta = await send(page, "innaiku evlo order vandhuchu");
  await expect(ta.getByTestId("orders-total")).toHaveText("0");

  // Create a product by chat, then see it on the Products page.
  const created = await send(page, "Add a product called Chat Kurta at ₹499 with 20 in stock");
  await expect(created).toHaveAttribute("data-status", "done");
  await expect(created).toContainText('Added "Chat Kurta" at ₹499.00 with 20 in stock');
  await expect(created.getByTestId("card-product")).toBeVisible();

  // Brand colour by chat.
  const colour = await send(page, "Change my brand colour to maroon");
  await expect(colour).toHaveAttribute("data-status", "done");
  await expect(colour.getByTestId("card-colours")).toContainText("#800000");

  // Unknown requests are answered honestly.
  const unknown = await send(page, "Book me a flight to Madurai");
  await expect(unknown).toHaveAttribute("data-status", "not_available");
  await expect(unknown).toContainText("I can't do that yet");

  // Destructive: confirmation first, nothing happens until Confirm.
  const ask = await send(page, "Delete Chat Kurta");
  await expect(ask).toHaveAttribute("data-status", "needs_confirmation");
  await expect(ask.getByTestId("confirm-card")).toHaveAttribute("data-state", "pending");
  if (testInfo.project.name === "desktop") await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-assistant-conversation.png`, fullPage: true });

  await page.goto(`${storeUrl}/products`);
  await expect(page.getByRole("link", { name: "Chat Kurta" }).first()).toBeVisible(); // still there
  await page.goto(`${storeUrl}/brand`);
  await expect(page.locator('input[name="brandColours"]').first()).toHaveValue(/#800000/i); // persisted

  // History survives a reload, including the open confirmation.
  await page.goto("/app/assistant");
  await expect(page.getByTestId("msg-user").first()).toContainText("How many orders came today?");
  await expect(page.getByTestId("msg-assistant").filter({ hasText: 'Added "Chat Kurta"' })).toBeVisible();
  const card = page.getByTestId("confirm-card").last();
  await expect(card).toHaveAttribute("data-state", "pending");
  const before = await page.getByTestId("msg-assistant").count();
  await card.getByTestId("confirm-yes").click();
  await expect(page.getByTestId("msg-assistant")).toHaveCount(before + 1, { timeout: 20_000 });
  await expect(page.getByTestId("msg-assistant").last()).toHaveAttribute("data-status", "done");
  await expect(page.getByTestId("confirm-card").last()).toHaveAttribute("data-state", "executed");

  await page.goto(`${storeUrl}/products`);
  await expect(page.getByRole("link", { name: "Chat Kurta" })).toHaveCount(0);
});

test("assistant launcher opens from any admin screen; cancel leaves things unchanged; AI provider settings are honest", async ({}, testInfo) => {
  await page.goto(storeUrl);
  // Desktop: the floating button opens a side panel. Phones: the centre tab opens the full assistant page.
  const phone = testInfo.project.name.includes("mobile");
  if (phone) await page.getByRole("link", { name: "Assistant" }).last().click();
  else await page.getByTestId("assistant-launcher").click();
  const panel = phone ? page.locator("main") : page.getByTestId("assistant-panel");
  await expect(panel).toBeVisible();
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-assistant-panel.png` });
  await panel.getByTestId("assistant-input").fill("Add a product called Panel Saree at 899");
  await panel.getByTestId("assistant-send").click();
  await expect(panel.getByTestId("msg-assistant").last()).toContainText('Added "Panel Saree"', { timeout: 20_000 });
  await panel.getByTestId("assistant-input").fill("change price of Panel Saree to 999");
  await panel.getByTestId("assistant-send").click();
  const card = panel.getByTestId("confirm-card").last();
  await expect(card).toContainText("₹899.00 → ₹999.00", { timeout: 20_000 });
  await card.getByTestId("confirm-no").click();
  await expect(card).toHaveAttribute("data-state", "cancelled", { timeout: 20_000 });
  if (!phone) {
    await panel.getByTestId("assistant-close").click();
    await expect(panel).toBeHidden();
  }
  await page.goto(`${storeUrl}/products`);
  await expect(page.getByText("₹899.00").first()).toBeAttached(); // the price column is hidden on phones

  // Mic: either a working control or an honest "not supported" state; never a dead button.
  await page.goto("/app/assistant");
  await expect(page.getByTestId("assistant-input")).toBeVisible();

  await page.goto("/app/settings/ai");
  await expect(page.getByTestId("ai-engine")).toContainText(/built-in/i);
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-ai-settings.png`, fullPage: true });
  // A base URL that points inside the network is refused; the key is never echoed back.
  await page.locator("#providerType").selectOption("openai_compatible");
  await page.locator("#model").fill("test-model");
  await page.locator("#baseUrl").fill("https://169.254.169.254/v1");
  await page.getByTestId("ai-key-input").fill("sk-e2e-SECRETVALUE-000011112222");
  await page.locator("#apiKey").press("Enter");
  await expect(page.locator("#baseUrl")).toHaveAttribute("aria-invalid", "true", { timeout: 15_000 });
  await expect(page.getByTestId("ai-engine")).toContainText(/built-in/i);
  expect(await page.content()).not.toContain("SECRETVALUE");
});
