import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`gs-${uid()}@example.test`);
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

async function addActiveProduct(page: Page, storeUrl: string, name: string, price: string, sku: string, stock: string) {
  await page.goto(`${storeUrl}/products/new`);
  await page.getByLabel("Product name").fill(name);
  await page.getByLabel(/Base price/).fill(price);
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\?created=1$/);
  const add = page.getByTestId("add-variant-form");
  await add.getByLabel("SKU").fill(sku);
  await add.getByLabel("Variant title").fill("Default");
  await add.getByLabel("Opening stock").fill(stock);
  await add.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByTestId("variant-row")).toHaveCount(1);
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

/** One signup per project (sign-up is rate limited per IP across the whole run); serial scenarios share one store. */
test.describe.serial("growth studio phase A: domains, publishing and search settings", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    await addActiveProduct(page, storeUrl, "Handloom Scarf", "1499.00", "GS-1", "5");
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("domains page (draft store): honest empty state, validation, DNS records, no fake 'live', remove with confirmation", async ({}, testInfo) => {
    // Store page links to both new screens.
    await page.goto(storeUrl);
    await expect(page.getByTestId("domains-link")).toBeVisible();
    await expect(page.getByTestId("seo-link")).toBeVisible();
    await page.getByTestId("domains-link").click();
    await expect(page).toHaveURL(/\/domains$/);
    await expect(page.getByRole("heading", { name: "Domains and publishing" })).toBeVisible();

    await expect(page.getByTestId("publish-state")).toContainText("Draft");
    await expect(page.getByTestId("platform-address")).toContainText(/\/s\/|localhost/);
    await expect(page.getByText("No custom domain yet")).toBeVisible();
    await noHorizontalOverflow(page);

    // Invalid input is refused with a plain message and nothing is added.
    const add = page.getByTestId("add-domain-form");
    await add.getByLabel("Your domain").fill("localhost");
    await add.getByRole("button", { name: "Add domain" }).click();
    await expect(add.getByText(/reserved|real top-level|Enter a full domain/).first()).toBeVisible();
    await add.getByLabel("Your domain").fill("127.0.0.1");
    await add.getByRole("button", { name: "Add domain" }).click();
    await expect(add.getByText("IP addresses cannot be used. Enter a domain name.")).toBeVisible();
    await expect(page.getByTestId("domain-row")).toHaveCount(0);

    // Valid domain: added, unchecked, never "Live".
    const host = `shop-${uid()}.example.org`;
    await add.getByLabel("Your domain").fill(host);
    await add.getByRole("button", { name: "Add domain" }).click();
    const row = page.getByTestId("domain-row").first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(host);
    await expect(row).toContainText("DNS not checked");
    await expect(row.getByText("Live", { exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Make main address" })).toHaveCount(0);
    // Duplicate on the same store is explained.
    await add.getByLabel("Your domain").fill(host.toUpperCase());
    await add.getByRole("button", { name: "Add domain" }).click();
    await expect(add.getByText("This domain is already on your list.").first()).toBeVisible();

    // Progressive disclosure: DNS records (TXT ownership, routing target honestly "not configured" here).
    await row.getByText("DNS records to add").click();
    await expect(row.getByTestId("dns-record").first()).toContainText(`_digitechzo-verify.${host}`);
    await expect(row.getByTestId("dns-record").first()).toContainText("digitechzo-verify=");
    await expect(row).toContainText("not configured");
    await expect(row).toContainText("SSL is issued by the hosting provider; not verified yet");
    await expect(row.getByRole("button", { name: "Copy value" }).first()).toBeVisible();
    await noHorizontalOverflow(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-domains.png`, fullPage: true });

    // Check DNS: the sandbox has no DNS for this made-up domain; the result is never "verified"/"Live".
    await row.getByRole("button", { name: "Check DNS" }).click();
    await expect(row.getByText(/could not find the ownership record|lookup did not complete/).first()).toBeVisible({ timeout: 30_000 });
    await expect(row).not.toContainText("Ownership verified");
    await expect(row.getByText("Live", { exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Make main address" })).toHaveCount(0);

    // Remove asks first.
    await row.getByRole("button", { name: "Remove" }).click();
    await expect(row.getByText(`Remove ${host}?`)).toBeVisible();
    await row.getByRole("button", { name: "Keep it" }).click();
    await expect(page.getByTestId("domain-row")).toHaveCount(1);
    await row.getByRole("button", { name: "Remove" }).click();
    await row.getByRole("button", { name: "Yes, remove" }).click();
    await expect(page.getByTestId("domain-row")).toHaveCount(0);
  });

  test("publish through the real checklist, then unpublish (with confirmation) hides the store; publish again restores it", async ({}, testInfo) => {
    // Publish needs the real checklist; do it on the store page like a merchant would.
    await page.goto(`${storeUrl}/settings`);
    await page.getByRole("checkbox", { name: /Cash on delivery/ }).check();
    await page.getByLabel("Flat shipping fee").fill("50");
    await page.getByLabel("Tax rate (%)").fill("18");
    await page.getByTestId("reviewed-checkbox").check();
    await page.getByRole("button", { name: "Save checkout settings" }).click();
    await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
    await page.goto(`${storeUrl}/storefront`);
    for (const title of ["Returns and refunds", "Privacy", "Terms of sale"]) {
      const d = page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
      await d.locator("summary").click();
      await d.getByLabel("Page text").fill(`# ${title}\nThis is the merchant's own synthetic test wording.`);
      await d.getByLabel("Published").check();
      await d.getByRole("button", { name: "Save page" }).click();
      await expect(d.getByText("Saved and published.")).toBeVisible();
    }
    const addressText = (await page.getByTestId("public-address").textContent()) ?? "";
    const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(addressText.trim());
    slug = (m?.[1] ?? m?.[2])!;
    expect(slug).toBeTruthy();

    // Draft: sitemap does not exist, robots disallows everything.
    expect((await page.request.get(`/s/${slug}/sitemap.xml`)).status()).toBe(404);
    expect(await (await page.request.get(`/s/${slug}/robots.txt`)).text()).toBe("User-agent: *\nDisallow: /\n");

    // Publish from the domains page.
    await page.goto(`${storeUrl}/domains`);
    await expect(page.getByTestId("publish-state")).toContainText("Draft");
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("publish-state")).toContainText("Published", { timeout: 15_000 });
    await expect(page.getByTestId("open-store")).toBeVisible();

    // Live public store: indexable, sitemap lists real content, robots protects cart/checkout/order.
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toBeVisible();
    const sitemap = await page.request.get(`/s/${slug}/sitemap.xml`);
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).toContain("/products/handloom-scarf</loc>");
    expect(xml).not.toMatch(/\/cart|\/checkout|\/order/);
    const robots = await (await page.request.get(`/s/${slug}/robots.txt`)).text();
    expect(robots).toMatch(/Disallow: \/s\/[a-z0-9-]+\/cart/);
    expect(robots).toMatch(/Disallow: \/s\/[a-z0-9-]+\/checkout/);
    expect(robots).toMatch(/Disallow: \/s\/[a-z0-9-]+\/order/);
    expect(robots).toContain("Sitemap:");

    // Unpublish asks for confirmation first.
    await page.goto(`${storeUrl}/domains`);
    await page.getByTestId("unpublish-start").click();
    await expect(page.getByTestId("unpublish-confirm")).toContainText("Shoppers will see");
    await noHorizontalOverflow(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-unpublish-confirm.png`, fullPage: true });
    await page.getByRole("button", { name: "Keep it published" }).click();
    await expect(page.getByTestId("unpublish-confirm")).toHaveCount(0);
    await page.getByTestId("unpublish-start").click();
    await page.getByRole("button", { name: "Yes, unpublish" }).click();
    await expect(page.getByTestId("publish-state")).toContainText("Unpublished", { timeout: 15_000 });

    // Public side: not open, noindex, no sitemap, nothing leaks.
    await page.goto(`/s/${slug}`);
    await expect(page.getByRole("heading", { name: "This store is not open yet" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByText("Handloom Scarf")).toHaveCount(0);
    expect((await page.request.get(`/s/${slug}/sitemap.xml`)).status()).toBe(404);
    expect(await (await page.request.get(`/s/${slug}/robots.txt`)).text()).toBe("User-agent: *\nDisallow: /\n");

    // Publish again (the checklist rules still apply and pass).
    await page.goto(`${storeUrl}/domains`);
    await expect(page.getByTestId("publish-state")).toContainText("Unpublished");
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("publish-state")).toContainText("Published", { timeout: 15_000 });
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toBeVisible();
  });

  test("search settings: missing list, live preview, saved title reaches the public page, JSON-LD is real, redirects work and loops are refused", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/seo`);
    await expect(page.getByRole("heading", { name: "Search settings" })).toBeVisible();
    await expect(page.getByTestId("seo-summary")).toContainText("have no page title");
    await expect(page.getByTestId("seo-entity").filter({ hasText: "Handloom Scarf" })).toContainText("Missing title and description");
    await noHorizontalOverflow(page);

    await page.getByTestId("seo-entity").filter({ hasText: "Handloom Scarf" }).click();
    await expect(page.getByTestId("seo-form")).toBeVisible();
    // Fallback preview first, no invented text.
    await expect(page.getByTestId("seo-preview-title")).toHaveText("Handloom Scarf · Aurora Goods");
    // Live preview follows typing and warns about long titles.
    await page.getByLabel("Page title").fill("Handloom Scarf by Aurora");
    await expect(page.getByTestId("seo-preview-title")).toHaveText("Handloom Scarf by Aurora");
    await page.getByLabel("Description", { exact: true }).fill("Soft handloom scarf, made to order.");
    await expect(page.getByTestId("seo-preview-desc")).toHaveText("Soft handloom scarf, made to order.");
    await expect(page.getByTestId("seo-preview-url")).toContainText("products");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-seo-editor.png`, fullPage: true });
    await noHorizontalOverflow(page);
    await page.getByRole("button", { name: "Save search settings" }).click();
    await expect(page.getByText("Search settings saved.")).toBeVisible();
    await page.goto(`${storeUrl}/seo`);
    await expect(page.getByTestId("seo-entity").filter({ hasText: "Handloom Scarf" })).toContainText("Title and description set");

    // Public page: saved title/description, Open Graph, Twitter, canonical, real JSON-LD only.
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await expect(page).toHaveTitle("Handloom Scarf by Aurora");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Soft handloom scarf, made to order.");
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Handloom Scarf by Aurora");
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/products\/handloom-scarf$/);
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"@type":"Product"');
    expect(ld).toContain('"priceCurrency":"INR"');
    expect(ld).toContain("InStock");
    expect(ld).not.toMatch(/aggregateRating|review/i);
    // Cart and checkout are never indexed.
    await page.goto(`/s/${slug}/cart`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    // Redirects: loop refused, valid one works, external host refused.
    await page.goto(`${storeUrl}/seo`);
    const form = page.getByTestId("redirect-form");
    await form.getByLabel("Old path").fill("/old-scarf");
    await form.getByLabel("New path").fill("https://evil.example.com/");
    await form.getByRole("button", { name: "Add redirect" }).click();
    await expect(form.getByText(/own store/)).toBeVisible();
    await form.getByLabel("Old path").fill("/old-scarf");
    await form.getByLabel("New path").fill("/products/handloom-scarf");
    await form.getByRole("button", { name: "Add redirect" }).click();
    await expect(page.getByTestId("redirect-row")).toHaveCount(1);
    await form.getByLabel("Old path").fill("/products/handloom-scarf");
    await form.getByLabel("New path").fill("/old-scarf");
    await form.getByRole("button", { name: "Add redirect" }).click();
    await expect(form.getByText(/would create a loop/)).toBeVisible();
    await expect(page.getByTestId("redirect-row")).toHaveCount(1);
    await noHorizontalOverflow(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-seo-redirects.png`, fullPage: true });
    await page.goto(`/s/${slug}/old-scarf`);
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/products/handloom-scarf$`));
    await page.goto(`${storeUrl}/seo`);
    await page.getByTestId("redirect-row").getByRole("button", { name: /Remove/ }).click();
    await expect(page.getByTestId("redirect-row")).toHaveCount(0);
    expect((await page.goto(`/s/${slug}/old-scarf`))?.status()).toBe(404);
  });

  test("both pages fit a 390 px wide phone without sideways scrolling and keep 44 px touch targets for their main buttons", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["domains", "seo"]) {
      await page.goto(`${storeUrl}/${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await noHorizontalOverflow(page);
    }
    await page.goto(`${storeUrl}/seo`);
    await page.getByTestId("seo-entity").first().click();
    await page.getByText("Social sharing and canonical address (optional)").click();
    await noHorizontalOverflow(page);
    await page.goto(`${storeUrl}/domains`);
    for (const b of await page.getByRole("button", { name: /Add domain|Unpublish store|Publish store/ }).all()) {
      const box = await b.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(43);
    }
  });
});
