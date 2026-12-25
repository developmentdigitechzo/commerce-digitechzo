import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Unified operations, end to end with synthetic data (INR, no tax configured so totals are exact):
 *   Linen Shirt LS-1 1,000.00 x 2 + Canvas Bag CB-1 250.00 x 1 = 2,250.00, cash 3,000.00 received, change 750.00.
 * Then: stock reduced (8 and 4), a stock count finds 1 shirt missing and applies it (7), and the day is closed with
 * the cash counted (2,250.00 expected).
 */
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const SHOTS = process.env.E2E_SHOTS_DIR;

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test.describe.serial("counter billing, stock audit, day close", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Kavya Raman");
    await page.getByLabel("Work email").fill(`counter-${uid()}@example.test`);
    await page.getByLabel("Business or organization name").fill("Jasmine Retail");
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.getByTestId("choose-create").click();
    await page.getByLabel("Store name").fill("Jasmine Goods");
    await page.getByLabel("Country / region").selectOption("IN");
    await page.getByRole("button", { name: "Create draft store" }).click();
    await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
    storeUrl = page.url();

    for (const p of [
      { name: "Linen Shirt", price: "1000.00", sku: "LS-1", stock: "10" },
      { name: "Canvas Bag", price: "250.00", sku: "CB-1", stock: "5" },
    ]) {
      await page.goto(`${storeUrl}/products/new`);
      await page.getByLabel("Product name").fill(p.name);
      await page.getByLabel(/Base price/).fill(p.price);
      await page.getByLabel("Status").selectOption("active");
      await page.getByRole("button", { name: "Create product" }).click();
      await expect(page).toHaveURL(/\?created=1$/);
      const add = page.getByTestId("add-variant-form");
      await add.getByLabel("SKU").fill(p.sku);
      await add.getByLabel("Variant title").fill("Default");
      await add.getByLabel("Opening stock").fill(p.stock);
      await add.getByRole("button", { name: "Add variant" }).click();
      await expect(page.getByTestId("variant-row")).toHaveCount(1);
    }
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("bill two items with cash, see the receipt and the reduced stock", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/counter`);
    await expect(page.getByRole("heading", { name: "Counter billing" })).toBeVisible();
    await expect(page.getByTestId("bill-empty")).toBeVisible();
    await noSidewaysScroll(page);

    await page.getByTestId("counter-search").fill("LS-1");
    await page.getByTestId("counter-result-LS-1").click();
    await page.getByRole("button", { name: /More Linen Shirt/ }).click();
    await page.getByTestId("counter-search").fill("CB-1");
    await expect(page.getByTestId("counter-result-CB-1")).toBeVisible();
    await page.getByTestId("counter-search").press("Enter"); // exact SKU is added without a tap
    await expect(page.getByTestId("bill-line")).toHaveCount(2);
    await expect(page.getByTestId("counter-total")).toContainText("2,250.00");

    await page.getByTestId("tender-cash").click();
    await page.getByTestId("cash-received").fill("3000");
    await expect(page.getByTestId("cash-change")).toContainText("750.00");
    await page.getByLabel("Name", { exact: true }).fill("Priya");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/counter-${testInfo.project.name}.png`, fullPage: true });
    await noSidewaysScroll(page);
    // The first answer is lost after the server saved the bill. Pressing again opens that same bill (the stock below
    // proves it was saved once), and the customer's name is still there to be sent again.
    const lost = "**/counter";
    let dropped = false;
    await page.route(lost, async (route) => {
      if (route.request().method() !== "POST" || dropped) return route.continue();
      dropped = true;
      await route.fetch({ maxRedirects: 0 });
      await route.abort();
    });
    await page.getByTestId("complete-bill").click();
    await expect(page.getByText(/We could not reach the server/)).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Priya");
    await page.unroute(lost);
    await page.getByTestId("complete-bill").click();

    await expect(page).toHaveURL(/\/counter\/bills\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("bill-saved")).toContainText("Cash of");
    await expect(page.getByTestId("bill-saved")).toContainText("recorded as received");
    await expect(page.getByTestId("invoice-number")).toContainText("1");
    await expect(page.getByTestId("invoice-total")).toContainText("2,250.00");
    await expect(page.getByTestId("invoice-payment")).toContainText("Received at the counter");
    await expect(page.getByTestId("invoice-page")).toContainText("Linen Shirt");
    await expect(page.getByTestId("invoice-page")).toContainText("Canvas Bag");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/receipt-${testInfo.project.name}.png`, fullPage: true });
    await noSidewaysScroll(page);

    // Stock came off the shelf exactly like an online sale: 10 -> 8 and 5 -> 4.
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-search").fill("LS-1");
    await expect(page.getByTestId("counter-result-LS-1")).toContainText("8 in stock");
    await page.getByTestId("counter-search").fill("CB-1");
    await expect(page.getByTestId("counter-result-CB-1")).toContainText("4 in stock");
    await expect(page.getByTestId("recent-bills")).toContainText("Cash");
  });

  test("back-to-back scans are all added, an unknown code is reported, and a lost connection keeps the bill", async () => {
    await page.goto(`${storeUrl}/counter`);
    const box = page.getByTestId("counter-search");
    await box.focus();
    // A scanner types and presses Enter without waiting for the screen. Part names force a lookup for each scan.
    for (const scan of ["Linen", "NOPE-9", "Canvas"]) {
      await page.keyboard.type(scan);
      await page.keyboard.press("Enter");
    }
    await expect(page.getByTestId("bill-line")).toHaveCount(2);
    await expect(page.getByTestId("scan-missed")).toContainText("NOPE-9");
    await expect(page.getByTestId("counter-total")).toContainText("1,250.00");
    await page.getByTestId("scan-missed").getByRole("button", { name: "OK" }).click();
    await expect(page.getByTestId("scan-missed")).toHaveCount(0);

    await context.setOffline(true);
    await page.getByRole("button", { name: /More Canvas Bag/ }).click();
    await expect(page.getByTestId("counter-total")).toContainText("No connection");
    await expect(page.getByTestId("bill-line")).toHaveCount(2);
    await context.setOffline(false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("counter-total")).toContainText("1,500.00");
  });

  test("a bill waits for a scan still being looked up, and a refused bill keeps the customer", async () => {
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-result-CB-1").click();
    await expect(page.getByTestId("counter-total")).toContainText("250.00");
    const button = page.getByRole("button", { name: /Complete bill/ });
    await expect(button).toBeEnabled();
    await page.route("**/counter-items?*", async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    await page.getByTestId("counter-search").fill("Linen");
    await page.getByTestId("counter-search").press("Enter");
    await expect(button).toBeDisabled();
    await expect(page.getByTestId("bill-line")).toHaveCount(2);
    await expect(page.getByTestId("counter-total")).toContainText("1,250.00");
    await page.unrouteAll({ behavior: "wait" });
    await page.getByLabel("Name", { exact: true }).fill("Priya");
    await page.getByLabel("Phone", { exact: true }).fill("12");
    await button.click();
    await expect(page.getByLabel("Phone", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("12");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Priya");
  });

  test("a lookup that hangs does not hold up the total or the bill", async ({ playwright }) => {
    test.setTimeout(60_000);
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-result-CB-1").click();
    await expect(page.getByTestId("counter-total")).toContainText("250.00");
    await page.route("**/counter-items?*", () => {}); // never answered
    await page.getByTestId("counter-search").fill("Linen");
    await page.getByTestId("counter-search").press("Enter");
    await page.getByTestId("counter-result-CB-1").click();
    await expect(page.getByTestId("counter-total")).toContainText("500.00");
    await expect(page.getByTestId("scan-missed")).toContainText("Linen", { timeout: 12_000 });
    await expect(page.getByRole("button", { name: /Complete bill/ })).toBeEnabled();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    // The lookup is for signed-in staff only.
    const visitor = await playwright.request.newContext();
    const url = new URL(page.url());
    const res = await visitor.get(`${url.origin}/api/app/stores/${url.pathname.split("/")[3]}/counter-items?q=CB`);
    expect(res.status()).toBe(401);
    expect((await res.json()).items).toEqual([]);
    await visitor.dispose();
  });

  test("a save that never left keeps choices and ticks on screen", async () => {
    await page.goto(`${storeUrl}/orders/new`);
    await page.locator("#variant-0").selectOption({ index: 1 });
    await page.getByLabel("Full name").fill("Asha");
    await page.getByLabel("Country").selectOption("US");
    const item = await page.locator("#variant-0").inputValue();
    await context.setOffline(true);
    await page.getByRole("button", { name: "Create order" }).click();
    await expect(page.getByText(/We could not reach the server/)).toBeVisible();
    await expect(page.locator("#variant-0")).toHaveValue(item);
    await expect(page.getByLabel("Country")).toHaveValue("US");
    await expect(page.getByLabel("Full name")).toHaveValue("Asha");
    await context.setOffline(false);

    await page.goto(`${storeUrl}/tax`);
    const tick = page.locator('input[name="taxInclusive"]');
    const before = await tick.isChecked();
    await tick.evaluate((el) => el.scrollIntoView({ block: "center" })); // clear of the sticky header
    await tick.setChecked(!before);
    await context.setOffline(true);
    await page.locator("form", { has: tick }).getByRole("button").last().click();
    await expect(page.getByText(/We could not reach the server/)).toBeVisible();
    expect(await tick.isChecked()).toBe(!before);
    await context.setOffline(false);
  });

  test("a full bill on a short computer screen keeps the total and the button in sight", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the pinned total is a desktop layout");
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-result-LS-1").click();
    await page.getByTestId("counter-result-CB-1").click();
    await expect(page.getByTestId("counter-total")).toContainText("1,250.00");
    await expect(page.getByTestId("counter-total")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("tender-cash")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("complete-bill")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("bill-line").last()).toBeInViewport({ ratio: 0.5 });
    await page.setViewportSize(before);
  });

  test("stock audit: count, review the variance, apply once", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/stock-audit`);
    await page.getByLabel("Name (optional)").fill("Shelf count");
    await page.getByRole("button", { name: "Create stock count" }).click();
    await expect(page).toHaveURL(/\/stock-audit\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Start counting" }).click();
    await expect(page.getByTestId("count-LS-1")).toBeVisible();
    // A box that is not a whole number is named, marked and focused; nothing is saved.
    await page.getByTestId("count-LS-1").fill("7x");
    await page.getByTestId("count-CB-1").fill("4");
    await page.getByRole("button", { name: "Save counts" }).click();
    await expect(page.getByTestId("count-problem")).toContainText("1 box needs");
    await expect(page.getByTestId("count-LS-1")).toBeFocused();
    await expect(page.getByTestId("count-LS-1")).toHaveValue("7x");
    await expect(page.getByTestId("count-CB-1")).toHaveValue("4");
    await page.getByTestId("count-LS-1").fill("7");
    await expect(page.getByTestId("count-problem")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/audit-count-${testInfo.project.name}.png`, fullPage: true });
    await page.getByRole("button", { name: "Save counts" }).click();
    await expect(page.getByText("Saved 2 counts.")).toBeVisible();
    await page.getByRole("button", { name: "Review differences" }).click();
    await expect(page.getByTestId("audit-report")).toBeVisible();
    await expect(page.getByTestId("variance-LS-1")).toHaveText("-1");
    await expect(page.getByTestId("variance-CB-1")).toHaveText("0");
    await expect(page.getByTestId("audit-variance-count")).toHaveText("1");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/audit-review-${testInfo.project.name}.png`, fullPage: true });
    await noSidewaysScroll(page);
    await page.getByRole("button", { name: "Apply to stock" }).first().click(); // opens the confirmation
    await page.getByRole("dialog").getByRole("button", { name: "Apply to stock" }).click();
    await expect(page.getByTestId("audit-applied")).toBeVisible();
    await expect(page.getByTestId("audit-status")).toHaveAttribute("data-status", "applied");
    await expect(page.getByRole("button", { name: "Apply to stock" })).toHaveCount(0);

    // The correction is real: the counter now shows 7 shirts.
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-search").fill("LS-1");
    await expect(page.getByTestId("counter-result-LS-1")).toContainText("7 in stock");
  });

  test("day close: totals by method, count the cash, close once", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/day-close`);
    await expect(page.getByTestId("sum-cash")).toContainText("2,250.00");
    await expect(page.getByTestId("sum-card")).toContainText("0.00");
    await expect(page.getByTestId("sum-expected")).toContainText("2,250.00");
    await page.getByLabel(/Cash counted/).fill("2200");
    await page.getByRole("button", { name: "Close the day" }).click();
    await expect(page.getByTestId("day-state")).toContainText("Closed");
    await expect(page.getByTestId("closed-variance")).toContainText("50.00");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/day-close-${testInfo.project.name}.png`, fullPage: true });
    await noSidewaysScroll(page);
    // The owner may reopen it; the form is there for the owner only.
    await expect(page.getByTestId("reopen-form")).toBeVisible();
    // A closed day takes no new bill.
    await page.goto(`${storeUrl}/counter`);
    await page.getByTestId("counter-search").fill("CB-1");
    await page.getByTestId("counter-result-CB-1").click();
    await page.getByTestId("complete-bill").click();
    await expect(page.getByText(/already closed/)).toBeVisible();
  });
});
