import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Blog, end to end with synthetic data: create a draft (HTML refused, live counters) -> preview -> storefront still
 * shows nothing -> publish with confirmation -> visible on the storefront with article data, canonical and sitemap ->
 * unpublish -> the post is gone (404) and leaves the sitemap.
 */
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test.describe.serial("blog: write, preview, publish, read, unpublish", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";
  let postUrl = "";
  const postSlug = "caring-for-handloom-scarves";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Asha Rao");
    await page.getByLabel("Work email").fill(`blog-${uid()}@example.test`);
    await page.getByLabel("Business or organization name").fill("Lotus Retail");
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.getByTestId("choose-create").click();
    await page.getByLabel("Store name").fill("Lotus Goods");
    await page.getByLabel("Country / region").selectOption("IN");
    await page.getByRole("button", { name: "Create draft store" }).click();
    await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
    storeUrl = page.url();

    await page.goto(`${storeUrl}/products/new`);
    await page.getByLabel("Product name").fill("Linen Shirt");
    await page.getByLabel(/Base price/).fill("1000.00");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\?created=1$/);
    const add = page.getByTestId("add-variant-form");
    await add.getByLabel("SKU").fill("LS-1");
    await add.getByLabel("Variant title").fill("Default");
    await add.getByLabel("Opening stock").fill("10");
    await add.getByRole("button", { name: "Add variant" }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(1);

    await page.goto(`${storeUrl}/storefront`);
    const text = ((await page.getByTestId("public-address").textContent()) ?? "").trim();
    const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(text);
    slug = m?.[1] ?? m?.[2] ?? "";
    expect(slug).not.toBe("");

    // Open the store through the real checklist.
    await page.goto(`${storeUrl}/settings`);
    await page.getByRole("checkbox", { name: /Cash on delivery/ }).check();
    await page.getByTestId("reviewed-checkbox").check();
    await page.getByRole("button", { name: "Save checkout settings" }).click();
    await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
    await page.goto(`${storeUrl}/storefront`);
    for (const title of ["Returns and refunds", "Privacy", "Terms of sale"]) {
      const sec = page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
      await sec.locator("summary").click();
      await sec.getByLabel("Page text").fill(`# ${title}\nThis is the merchant's own synthetic test wording.`);
      await sec.getByLabel("Published").check();
      await sec.getByRole("button", { name: "Save page" }).click();
      await expect(sec.getByText("Saved and published.")).toBeVisible();
    }
    await page.goto(storeUrl);
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("store-status")).toHaveText("Active");
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("merchant writes a draft: HTML is refused, counters are live, the draft is saved", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/blog`);
    await expect(page.getByText("No posts yet")).toBeVisible();
    await page.getByTestId("blog-new").click();
    await expect(page).toHaveURL(/\/blog\/new$/);

    await page.getByLabel("Title", { exact: true }).fill("Caring for handloom scarves");
    await page.getByLabel("Short summary").fill("Three simple habits that keep wool soft.");
    // Raw HTML is refused with a plain message and nothing is saved.
    await page.getByLabel("Post text").fill('# Wash\n\n<script>alert(1)</script> Wash cold.');
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page.getByTestId("blog-form")).toContainText("HTML is not supported");
    await expect(page).toHaveURL(/\/blog\/new$/);

    await page.getByLabel("Post text").fill("# Wash gently\n\nWash **cold** and dry flat.\n\n- No bleach\n- No wringing\n\nRead [our shipping page](javascript:alert(1)) and [care tips](https://example.com/care).");
    await page.getByText("Search engine settings (optional)").click();
    await page.getByLabel("Search title").fill("Scarf care guide | Lotus Goods");
    await expect(page.getByTestId("seo-title-count")).toContainText("30 of 70 characters");
    await page.getByLabel("Search description").fill("How to wash and store handloom scarves.");
    await expect(page.getByTestId("seo-desc-count")).toContainText("39 of 170 characters");
    await expect(page.getByTestId("blog-seo-preview")).toContainText("Scarf care guide | Lotus Goods");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-blog-editor.png`, fullPage: true });
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/blog\/[0-9a-f-]{36}\?saved=1$/);
    postUrl = page.url().split("?")[0]!;
    await expect(page.getByTestId("blog-status-text")).toContainText("Draft. Not visible to shoppers.");
    await expect(page.getByLabel("Address")).toHaveValue(postSlug);
  });

  test("preview shows the draft to the merchant only; the storefront shows nothing", async ({ browser }, testInfo) => {
    const href = await page.getByTestId("blog-preview-link").getAttribute("href");
    expect(href).toBe(`${storeUrl.replace(/^https?:\/\/[^/]+/, "")}/preview/blog/${postSlug}`);
    await page.goto(href!);
    await expect(page.getByTestId("blog-post")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Caring for handloom scarves");
    await expect(page.getByTestId("blog-body")).toContainText("Wash cold and dry flat.");
    await expect(page.getByTestId("preview-banner")).toBeVisible();
    // The unsafe link is plain text, never a link; the safe one is.
    await expect(page.getByTestId("blog-body").locator("a")).toHaveCount(1);
    await expect(page.getByTestId("blog-body").locator("a")).toHaveAttribute("href", "https://example.com/care");
    await expect(page.getByTestId("blog-body")).toContainText("javascript:alert(1)");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-blog-preview.png`, fullPage: true });

    // Anonymous shopper: no list entry, no post.
    const anon = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    const shopper = await anon.newPage();
    const direct = await shopper.goto(`/s/${slug}/blog/${postSlug}`);
    expect(direct?.status()).toBe(404);
    await shopper.goto(`/s/${slug}/blog`);
    await expect(shopper.getByTestId("blog-empty")).toBeVisible();
    await expect(shopper.getByTestId("nav-blog")).toHaveCount(0);
    const preview = await shopper.goto(`/app/stores/${storeUrl.split("/").pop()}/preview/blog/${postSlug}`);
    expect(preview?.url()).not.toContain("/preview/blog"); // sent to sign in
    await anon.close();
  });

  test("owner publishes with a confirmation step and the post goes live with article data", async ({ browser }, testInfo) => {
    await page.goto(postUrl);
    await page.getByTestId("blog-publish").click();
    await expect(page.getByTestId("blog-publish-confirm")).toContainText("Shoppers will be able to read it");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("blog-status-text")).toContainText("Draft");
    await page.getByTestId("blog-publish").click();
    await page.getByRole("button", { name: "Yes, publish" }).click();
    await expect(page.getByTestId("blog-status-text")).toContainText("Published. Visible to shoppers.");

    const anon = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    const shopper = await anon.newPage();
    await shopper.goto(`/s/${slug}/blog`);
    await expect(shopper.getByTestId("blog-card")).toHaveCount(1);
    await expect(shopper.getByTestId("blog-card")).toContainText("Three simple habits that keep wool soft.");
    await expect(shopper.getByTestId("nav-blog")).toBeVisible();
    await noSidewaysScroll(shopper);
    await shopper.getByRole("link", { name: "Caring for handloom scarves", exact: true }).click();
    await expect(shopper.getByRole("heading", { level: 1 })).toHaveText("Caring for handloom scarves");
    await expect(shopper.getByTestId("preview-banner")).toHaveCount(0);
    expect(await shopper.title()).toBe("Scarf care guide | Lotus Goods");
    await expect(shopper.locator('meta[name="description"]')).toHaveAttribute("content", "How to wash and store handloom scarves.");
    await expect(shopper.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/blog/${postSlug}$`));
    await expect(shopper.locator('meta[property="og:type"]')).toHaveAttribute("content", "article");
    const ld = JSON.parse((await shopper.locator('script[type="application/ld+json"]').first().textContent()) ?? "{}");
    expect(ld).toMatchObject({ "@type": "BlogPosting", headline: "Caring for handloom scarves" });
    await noSidewaysScroll(shopper);
    await shopper.screenshot({ path: `screenshots/${testInfo.project.name}-blog-post.png`, fullPage: true });

    const map = await (await shopper.request.get(`/s/${slug}/sitemap.xml`)).text();
    expect(map).toContain(`/blog/${postSlug}</loc>`);
    expect(map).toContain("/blog</loc>");
    await anon.close();
  });

  test("unpublish removes it from the storefront and the sitemap", async ({ browser }, testInfo) => {
    await page.goto(postUrl);
    await page.getByTestId("blog-unpublish").click();
    await page.getByRole("button", { name: "Yes, unpublish" }).click();
    await expect(page.getByTestId("blog-status-text")).toContainText("Draft. Not visible to shoppers.");

    const anon = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    const shopper = await anon.newPage();
    expect((await shopper.goto(`/s/${slug}/blog/${postSlug}`))?.status()).toBe(404);
    await shopper.goto(`/s/${slug}/blog`);
    await expect(shopper.getByTestId("blog-empty")).toBeVisible();
    const map = await (await shopper.request.get(`/s/${slug}/sitemap.xml`)).text();
    expect(map).not.toContain("/blog");
    await anon.close();

    await page.goto(`${storeUrl}/blog`);
    await expect(page.getByTestId("blog-row")).toHaveCount(1);
    await expect(page.getByTestId("blog-row")).toContainText("Draft. Not public.");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-blog-list.png`, fullPage: true });
  });
});
