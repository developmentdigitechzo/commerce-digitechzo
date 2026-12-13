import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page, storeName = "Aurora Goods") {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`sf-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill(storeName);
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addActiveProduct(page: Page, storeUrl: string, name: string, price: string, sku: string, stock: string) {
  await page.goto(`${storeUrl}/products/new`);
  await page.getByLabel("Product name").fill(name);
  await page.getByLabel(/Base price/).fill(price);
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\?created=1$/);
  const productUrl = page.url().split("?")[0]!;
  const add = page.getByTestId("add-variant-form");
  await add.getByLabel("SKU").fill(sku);
  await add.getByLabel("Variant title").fill("Default");
  await add.getByLabel("Opening stock").fill(stock);
  await add.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByTestId("variant-row")).toHaveCount(1);
  return productUrl;
}

async function readSlug(page: Page, storeUrl: string): Promise<string> {
  await page.goto(`${storeUrl}/storefront`);
  const text = (await page.getByTestId("public-address").textContent()) ?? "";
  const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(text.trim());
  const slug = m?.[1] ?? m?.[2];
  if (!slug) throw new Error(`could not read slug from "${text}"`);
  return slug;
}

/**
 * One signup per project (the sign-up rate limit is per IP and shared by the whole e2e run), then three
 * serial scenarios on the same store: draft/404/host mode -> preview and archive -> settings editing.
 */
test.describe.serial("storefront", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let storeId = "";
  let slug = "";
  let scarfUrl = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    storeId = storeUrl.split("/").pop()!;
    scarfUrl = await addActiveProduct(page, storeUrl, "Handloom Scarf", "1499.00", "HS-1", "3");
    await addActiveProduct(page, storeUrl, "Cotton Kurta", "2499.00", "CK-1", "40");
    slug = await readSlug(page, storeUrl);
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("draft store: public pages say not open, unknown or reserved slugs are real 404s, in path and host mode", async ({}, testInfo) => {
    const host = `http://${slug}.localhost:${PORT}`;

    // Path mode, draft store: friendly page, noindex, nothing about the store leaks.
    const res = await page.goto(`/s/${slug}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "This store is not open yet" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByText("Handloom Scarf")).toHaveCount(0);
    await expect(page.getByText("Aurora")).toHaveCount(0);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-not-open.png` });
    // Deep link on a draft store also shows nothing.
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await expect(page.getByText("Handloom Scarf")).toHaveCount(0);

    // Unknown, reserved and malformed slugs: real 404, same body, no tenant info.
    for (const bad of ["zz-no-such-store", "www", "shop", "A", "x_y"]) {
      const r = await page.goto(`/s/${bad}`);
      expect(r?.status(), bad).toBe(404);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }

    // Host mode (STORE_ROOT_DOMAIN=localhost:<port>): <slug>.localhost:<port> reaches the same store.
    const h = await page.goto(`${host}/`);
    expect(h?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "This store is not open yet" })).toBeVisible();
    expect((await page.goto(`http://zz-no-such-store.localhost:${PORT}/`))?.status()).toBe(404);
    expect((await page.goto(`http://a.b.localhost:${PORT}/`))?.status()).toBe(404);
    // A store host never serves the merchant app: /app/... is just another storefront path.
    await page.goto(`${host}/app/stores`);
    await expect(page.getByRole("heading", { name: "This store is not open yet" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    // Platform hosts (reserved labels and the bare root) pass through untouched.
    await page.goto(`http://app.localhost:${PORT}/login`);
    await expect(page.getByRole("button", { name: /sign in|log in/i })).toBeVisible();
    const health = await page.request.get(`http://localhost:${PORT}/api/health`);
    expect(health.ok()).toBe(true);
    // (Node's resolver cannot look up *.localhost, so address localhost and send the store Host header.)
    const eventsApi = await page.request.post(`http://127.0.0.1:${PORT}/api/v1/events`, { data: {}, headers: { host: `${slug}.localhost:${PORT}` } });
    expect(eventsApi.status()).toBe(401);
  });

  test("merchant previews the storefront: product appears, buy area is honest, archived product disappears", async ({ browser }, testInfo) => {

    // Store page links (and keeps the catalogue link).
    await page.goto(storeUrl);
    await expect(page.getByRole("link", { name: "Manage products" })).toBeVisible();
    await expect(page.getByTestId("storefront-link")).toBeVisible();
    await expect(page.getByTestId("preview-link")).toHaveAttribute("href", `/app/stores/${storeId}/preview`);

    // Preview renders full-bleed (no admin sidebar), flags itself, and is noindex.
    await page.goto(`${storeUrl}/preview`);
    await expect(page.getByTestId("preview-banner")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByTestId("product-card")).toHaveCount(2);
    await expect(page.getByTestId("hero-title")).toHaveText("Aurora Goods");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-home.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // Shop: search, no-match state, sort.
    await page.getByRole("link", { name: "Shop", exact: true }).first().click();
    await expect(page).toHaveURL(/\/preview\/shop$/);
    await expect(page.getByTestId("result-count")).toHaveText("2 products");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-shop.png`, fullPage: true });
    await page.getByLabel("Search", { exact: true }).fill("kurta");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByTestId("product-card")).toHaveCount(1);
    await page.getByLabel("Search", { exact: true }).fill("%");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByTestId("shop-empty")).toBeVisible();

    // Product page: price, truthful stock label, no purchase control.
    await page.goto(`${storeUrl}/preview/products/handloom-scarf`);
    await expect(page.getByTestId("product-title")).toHaveText("Handloom Scarf");
    await expect(page.getByTestId("product-price")).toContainText("1,499.00");
    await expect(page.getByText("Only 3 left")).toBeVisible();
    await expect(page.getByTestId("buy-area")).toContainText("Ordering is switched off in the preview");
    await expect(page.getByRole("button", { name: /add to (cart|bag)|buy/i })).toHaveCount(0);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-product.png`, fullPage: true });
    expect((await page.goto(`${storeUrl}/preview/products/nope`))?.status()).toBe(404);

    // Archive the product in the catalogue: it disappears from the storefront.
    await page.goto(scarfUrl);
    await page.getByRole("button", { name: /archive/i }).first().click();
    await expect(page.getByText(/archived/i).first()).toBeVisible();
    await page.goto(`${storeUrl}/preview/shop`);
    await expect(page.getByTestId("product-card")).toHaveCount(1);
    expect((await page.goto(`${storeUrl}/preview/products/handloom-scarf`))?.status()).toBe(404);

    // Signed-out users are sent to login (the tenant check itself is covered by the integration tests).
    const anon = await browser.newContext();
    const ap = await anon.newPage();
    await ap.goto(`http://localhost:${PORT}/app/stores/${storeId}/preview`);
    await expect(ap).toHaveURL(/\/login/);
    await anon.close();
  });

  test("merchant edits the storefront: theme, tagline, announcement, pages (template text cannot be published)", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/storefront`);
    await expect(page.getByTestId("visible-products")).toHaveText("1");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-admin.png`, fullPage: true });

    await page.locator('input[value="heritage-rani"]').check({ force: true });
    await page.getByLabel("Tagline").fill("Woven in heritage");
    await page.getByLabel("Announcement bar").fill("Festive edit is here");
    await page.locator('select[name="order_product_grid"]').selectOption("1");
    await page.getByLabel("Categories").first().uncheck();
    await page.getByRole("button", { name: "Save storefront" }).click();
    await expect(page.getByText("Storefront settings saved.")).toBeVisible();

    // Template page: placeholder text cannot be published.
    await page.getByText("Shipping", { exact: true }).click();
    const form = page.locator("form", { has: page.getByRole("button", { name: "Save page" }) }).first(); // only the opened page form is visible
    await form.getByLabel("Published").check();
    await form.getByRole("button", { name: "Save page" }).click();
    await expect(page.getByText(/Replace the \[TEMPLATE\] placeholder text/)).toBeVisible();
    await form.getByLabel("Page text").fill("# Delivery\nWe ship within 5 working days.\n- Tracked\n- Insured");
    await form.getByRole("button", { name: "Save page" }).click();
    await expect(page.getByText("Saved and published.")).toBeVisible();

    // Preview shows the choices; the published page is linked and rendered safely.
    await page.goto(`${storeUrl}/preview`);
    await expect(page.getByTestId("storefront")).toHaveAttribute("data-theme-preset", "heritage-rani");
    await expect(page.getByTestId("hero-title")).toHaveText("Woven in heritage");
    await expect(page.getByTestId("announcement")).toHaveText("Festive edit is here");
    await expect(page.getByRole("heading", { name: "Categories" })).toHaveCount(0);
    await page.getByRole("link", { name: "Shipping" }).click();
    await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();
    await expect(page.getByText("Insured")).toBeVisible();
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-storefront-page.png`, fullPage: true });
    expect((await page.goto(`${storeUrl}/preview/pages/privacy`))?.status()).toBe(404); // still unpublished
  });
});
