import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`rep-${uid()}@example.test`);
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

test.describe.serial("reports and activity: real numbers from saved orders, CSV download, plain-language activity", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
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

  const visible = (id: string) => page.locator(`[data-testid="${id}"]:visible`);
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  test("before any order: every report says No data yet and offers no download", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/reports`);
    await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
    await expect(visible("report-sales")).toContainText("No data yet");
    await expect(page.getByText("No data yet").first()).toBeVisible();
    await expect(page.getByTestId("csv-sales")).toHaveCount(0);
    await expect(page.getByTestId("report-summary")).toHaveCount(0);
    expect(await noOverflow()).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-reports-empty.png`, fullPage: true });
  });

  test("after two COD orders every report shows the real numbers and the CSV matches", async ({}, testInfo) => {
    await placeCodOrder(page, slug, 1);
    await placeCodOrder(page, slug, 2);

    // Sales by day: each order (1,499.00 + 50.00) + 18% tax = 1,827.82; two orders = 3,655.64.
    await page.goto(`${storeUrl}/reports?tab=sales&range=7`);
    await expect(page.getByRole("link", { name: "7 days" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("report-summary")).toContainText("3,655.64");
    const sales = visible("report-sales");
    await expect(sales).toContainText("₹3,655.64");
    await expect(sales).toContainText("₹1,827.82"); // average order
    await expect(sales).toContainText("2");
    expect(await noOverflow()).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-reports-sales.png`, fullPage: true });

    // CSV for this report: plain decimals, headers, no formula risk.
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("csv-sales").click()]);
    expect(download.suggestedFilename()).toMatch(/^sales-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
    const { readFileSync } = await import("node:fs");
    const csv = readFileSync((await download.path())!, "utf8").replace(/^\uFEFF/, "");
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Day,Currency,Orders,Order value,Coupon discounts,Average order");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2},INR,2,3655\.64,0\.00,1827\.82$/);

    await page.goto(`${storeUrl}/reports?tab=status&range=30`);
    await expect(visible("report-status")).toContainText("Placed");
    await expect(visible("report-status")).toContainText("100.0%");
    await page.goto(`${storeUrl}/reports?tab=products&range=30`);
    await expect(visible("report-products_revenue")).toContainText("Handloom Scarf");
    await expect(visible("report-products_revenue")).toContainText("₹2,998.00"); // 2 x 1,499.00 item sales
    await expect(visible("report-products_units")).toContainText("Handloom Scarf");
    await page.goto(`${storeUrl}/reports?tab=payments&range=30`);
    await expect(visible("report-payments")).toContainText("Cash on delivery");
    await expect(visible("report-payments")).toContainText("₹3,655.64");
    await page.goto(`${storeUrl}/reports?tab=coupons&range=30`);
    await expect(page.getByText("No data yet")).toBeVisible();
    await page.goto(`${storeUrl}/reports?tab=refunds&range=30`);
    await expect(page.getByText("No data yet")).toBeVisible();
    await page.goto(`${storeUrl}/reports?tab=customers&range=30`);
    await expect(visible("report-customers")).toContainText("New customers");
    await expect(page.getByTestId("report-summary")).toContainText("New customers");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-reports-customers.png`, fullPage: true });
  });

  test("custom dates are validated and bounded; a bad range says why and falls back", async () => {
    await page.goto(`${storeUrl}/reports?tab=sales&range=custom&from=2020-01-01&to=2026-12-01`);
    await expect(page.getByText("Those dates were not used")).toBeVisible();
    await expect(page.getByText(/Choose at most 366 days/)).toBeVisible();
    const today = new Date().toISOString().slice(0, 10);
    await page.goto(`${storeUrl}/reports?tab=sales&range=custom&from=${today}&to=${today}`);
    await expect(page.getByText("Those dates were not used")).toHaveCount(0);
    await expect(visible("report-sales")).toContainText("₹3,655.64");
    const bad = await page.request.get(`/api/app/stores/${storeUrl.split("/").pop()}/reports/sales?range=custom&from=2020-01-01&to=2026-12-01`);
    expect(bad.status()).toBe(400);
    const nope = await page.request.get(`/api/app/stores/${storeUrl.split("/").pop()}/reports/not-a-report`);
    expect(nope.status()).toBe(404);
  });

  test("activity page shows the product and order actions in plain words, and filters work", async ({}, testInfo) => {
    await page.goto("/app/settings/activity");
    await expect(page.getByRole("heading", { name: "Activity", level: 1 })).toBeVisible();
    const table = visible("activity-table");
    await expect(table).toContainText("A product was added");
    await expect(table).toContainText("Order #1001 was placed for ₹1,827.82.");
    await expect(table).toContainText("Order #1002 was placed for ₹1,827.82.");
    await expect(table).toContainText("A report was downloaded as CSV (sales).");
    await expect(table).toContainText("Priya Raman");
    await expect(table).not.toContainText("ghp_");
    expect(await noOverflow()).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-activity.png`, fullPage: true });
    await page.getByLabel("Action starts with").fill("order.");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/action=order\./);
    await expect(visible("activity-table")).toContainText("Order #1002 was placed");
    await expect(visible("activity-table")).not.toContainText("A product was added");
    await page.getByLabel("Action starts with").fill("bad value!");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("Those filters were not used")).toBeVisible();
  });
});
