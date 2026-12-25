import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`dash-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  return page.url();
}

async function placeCodOrder(page: Page, slug: string, n: number) {
  await page.goto(`/s/${slug}/products/handloom-scarf`);
  await page.getByTestId("add-to-cart").click();
  await expect(page.getByTestId("add-message")).toContainText("Added to your cart");
  await page.goto(`/s/${slug}/checkout`);
  await page.getByLabel("Full name").fill(`Asha Buyer ${n}`);
  await page.getByLabel("Email").fill(`asha${n}-${uid()}@example.test`);
  await page.getByLabel("Phone").fill("+91 98765 43210");
  await page.getByLabel("Address line 1").fill("12 Test Street");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("Postal code").fill("411001");
  await page.getByTestId("place-order").click();
  await expect(page).toHaveURL(new RegExp(`/s/${slug}/order/[A-Za-z0-9_-]{32}$`));
}

test.describe.serial("dashboard: real numbers move when orders are placed; usage screen is honest", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    // Product: 1,499.00, 7 in stock.
    await page.goto(`${storeUrl}/products/new`);
    await page.getByLabel("Product name").fill("Handloom Scarf");
    await page.getByLabel(/Base price/).fill("1499.00");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\?created=1$/);
    const add = page.getByTestId("add-variant-form");
    await add.getByLabel("SKU").fill("HS-1");
    await add.getByLabel("Variant title").fill("Default");
    await add.getByLabel("Opening stock").fill("7");
    await add.getByRole("button", { name: "Add variant" }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(1);
    // Settings, policies, publish.
    await page.goto(`${storeUrl}/settings`);
    await page.getByRole("checkbox", { name: /Cash on delivery/ }).check();
    await page.getByLabel("Flat shipping fee").fill("50");
    await page.getByLabel("Tax rate (%)").fill("18");
    await page.getByTestId("reviewed-checkbox").check();
    await page.getByRole("button", { name: "Save checkout settings" }).click();
    await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
    await page.goto(`${storeUrl}/storefront`);
    const text = (await page.getByTestId("public-address").textContent()) ?? "";
    const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(text.trim());
    slug = (m?.[1] ?? m?.[2])!;
    for (const title of ["Returns and refunds", "Privacy", "Terms of sale"]) {
      const d = page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
      await d.locator("summary").click();
      await d.getByLabel("Page text").fill(`# ${title}\nSynthetic test wording.`);
      await d.getByLabel("Published").check();
      await d.getByRole("button", { name: "Save page" }).click();
      await expect(d.getByText("Saved and published.")).toBeVisible();
    }
    await page.goto(storeUrl);
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("store-status")).toHaveText("Active");
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("before any order: honest empty state, no zero trends", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/dashboard`);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.getByText("No orders yet")).toBeVisible();
    await expect(page.getByTestId("period-strip")).toHaveCount(0);
    await expect(page.getByTestId("order-bars")).toHaveCount(0);
    await expect(page.getByTestId("stock-counts")).toContainText("0 out of stock · 0 low");
    await page.goto("/app");
    await expect(page.getByTestId("overview-no-orders")).toContainText("No data yet");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-dashboard-empty.png`, fullPage: true });
  });

  test("after two COD orders the numbers match, stock turns low and everything is per currency", async ({}, testInfo) => {
    await placeCodOrder(page, slug, 1);
    await placeCodOrder(page, slug, 2);
    await page.goto(`${storeUrl}/dashboard`);
    await expect(page.getByTestId("period-today-orders")).toHaveText("2");
    await expect(page.getByTestId("period-7d-orders")).toHaveText("2");
    await expect(page.getByTestId("period-30d-orders")).toHaveText("2");
    // Each order: (1,499.00 + 50.00) + 18% tax = 1,827.82; two orders = 3,655.64. Nothing collected yet.
    await expect(page.getByTestId("period-today-INR")).toContainText("₹3,655.64");
    await expect(page.getByTestId("period-today-INR")).toContainText("Paid ₹0.00");
    await expect(page.getByTestId("period-today-INR")).toContainText("average order ₹1,827.82");
    await expect(page.getByTestId("status-placed")).toHaveText("2");
    await expect(page.getByTestId("open-cod")).toHaveText("2");
    await expect(page.getByTestId("top-products")).toContainText("Handloom Scarf");
    await expect(page.getByTestId("top-products")).toContainText("2 units");
    await expect(page.getByTestId("stock-counts")).toContainText("0 out of stock · 1 low");
    await expect(page.getByTestId("stock-list")).toContainText("5 left");
    await expect(page.getByTestId("order-bars")).toHaveAttribute("aria-label", /2 orders/);
    await expect(page.getByText("Asha Buyer 2").locator("visible=true").first()).toBeVisible();
    // Range tabs are links and keep the current page.
    await page.getByRole("link", { name: "30 days" }).click();
    await expect(page).toHaveURL(/range=30/);
    await expect(page.getByRole("link", { name: "30 days" })).toHaveAttribute("aria-current", "page");
    // No horizontal scroll at the current width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-dashboard.png`, fullPage: true });

    await page.goto("/app");
    await expect(page.getByTestId("overview-orders")).toContainText("2");
    await expect(page.getByTestId("overview-INR")).toContainText("₹3,655.64");
    await page.goto(`${storeUrl}`);
    await page.getByTestId("dashboard-link").click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("usage screen: measured counts, no invented limits, storage measured, warns only", async ({}, testInfo) => {
    await page.goto("/app");
    if (testInfo.project.name === "desktop") {
      await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Usage" }).click();
    } else {
      await page.goto("/app/usage"); // the phone menu is a drawer; its links are covered by the shell tests
    }
    await expect(page).toHaveURL(/\/app\/usage$/);
    await expect(page.getByRole("heading", { name: "Usage", level: 1 })).toBeVisible();
    const row = (k: string) => page.locator(`[data-testid="usage-${k}"]:visible`);
    await expect(row("products")).toContainText("1");
    await expect(row("products")).toContainText("No limit set by platform");
    await expect(row("orders_monthly")).toContainText("2");
    await expect(row("staff_accounts")).toContainText("1");
    await expect(row("storage")).toContainText("0.0 MB"); // measured from the media library; no photos in this store
    await expect(page.getByTestId("usage-warnings")).toHaveCount(0);
    await expect(page.getByTestId("ai-units")).toHaveText("0");
    await expect(page.getByTestId("ai-cost")).toContainText("No AI use yet");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-usage.png`, fullPage: true });
  });
});
