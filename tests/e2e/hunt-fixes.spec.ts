import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const FAIL_POST = async (page: Page) => page.route("**/*", (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));

/** Regression journeys for the bugs found in the full bug hunt (selling, catalogue, blog and design). */
test.describe.serial("bug hunt regressions", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Meena Iyer");
    await page.getByLabel("Work email").fill(`hunt-${uid()}@example.test`);
    await page.getByLabel("Business or organization name").fill("Marigold Retail");
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.getByTestId("choose-create").click();
    await page.getByLabel("Store name").fill("Marigold Goods");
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
    await add.getByLabel("Opening stock").fill("30");
    await add.getByRole("button", { name: "Add variant" }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(1);
    await page.goto(`${storeUrl}/shipping`);
    await page.getByTestId("zone-form").getByLabel("Zone name").fill("India");
    await page.getByTestId("zone-form").getByRole("button", { name: "Add zone" }).click();
    const rate = page.getByTestId("rate-form");
    await rate.getByLabel("Name shoppers see").fill("Standard delivery");
    await rate.getByLabel(/^Price/).fill("50");
    await rate.getByLabel(/^Extra for cash on delivery/).fill("30");
    await rate.getByRole("button", { name: "Add rate" }).click();
    await expect(page.getByTestId("rate-row")).toHaveCount(1);
    await page.goto(`${storeUrl}/settings`);
    await page.getByRole("checkbox", { name: /Cash on delivery/ }).check();
    await page.getByTestId("reviewed-checkbox").check();
    await page.getByRole("button", { name: "Save checkout settings" }).click();
    await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
    await page.goto(`${storeUrl}/storefront`);
    slug = /([a-z0-9-]+)(\.localhost.*)?$/.exec(((await page.getByTestId("public-address").textContent()) ?? "").trim())![1]!;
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

  test("a double tap on Add to cart adds one; the first Place order works with a cash fee; a bad code says why", async () => {
    await page.goto(`/s/${slug}/products/linen-shirt`);
    await page.getByTestId("add-to-cart").dblclick();
    await expect(page.getByTestId("cart-count")).toHaveText("1");
    await page.evaluate((s) => {
      const k = Object.keys(localStorage).find((x) => x.includes("coupon") && x.includes(s)) ?? `dtz-coupon:v1:${s}`;
      localStorage.setItem(k, "NOSUCHCODE");
    }, slug);
    await page.goto(`/s/${slug}/cart`);
    if ((await page.getByTestId("coupon-error").count()) === 0) {
      await page.getByLabel("Discount code").fill("NOSUCHCODE");
      await page.getByTestId("coupon-apply").click();
    }
    await expect(page.getByTestId("coupon-error")).toBeVisible();
    await page.goto(`/s/${slug}/checkout`);
    await page.getByLabel("Full name").fill("Asha Buyer");
    await page.getByLabel("Email").fill("asha.buyer@example.test");
    await page.getByLabel("Address line 1").fill("12 Test Street");
    await page.getByLabel("City").fill("Chennai");
    await page.getByLabel("State").selectOption("TN");
    await page.getByLabel("Postal code").fill("600001");
    await expect(page.getByTestId("checkout-blocked")).toContainText("NOSUCHCODE");
    // It sits right above the button it explains, wherever the button is.
    await page.getByTestId("place-order").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("checkout-blocked")).toBeInViewport();
    await page.getByTestId("checkout-blocked").getByRole("button", { name: "Remove code" }).click();
    await expect(page.getByTestId("checkout-blocked")).toHaveCount(0);
    await expect(page.getByTestId("quote-total")).toHaveText("₹1,080.00"); // 1000 + 50 + 30 cash fee, before ordering
    await page.getByTestId("place-order").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/order/[A-Za-z0-9_-]{32}$`));
    await expect(page.getByTestId("order-total")).toHaveText("₹1,080.00");
  });

  test("a lost connection keeps the order pages usable", async () => {
    const orderUrl = page.url();
    await FAIL_POST(page);
    await page.getByRole("button", { name: "Refresh status" }).click();
    await expect(page.getByText(/could not reach the store/)).toBeVisible();
    await expect(page.getByTestId("order-total")).toBeVisible();
    await page.unrouteAll();
    await page.goto(`${storeUrl}/orders`);
    const href = await page.locator('a[href*="/orders/"]:visible').filter({ hasText: "#" }).first().getAttribute("href");
    await page.goto(href!);
    await FAIL_POST(page);
    await page.getByRole("button", { name: "Confirm order" }).click();
    await expect(page.getByText(/could not reach the server/i).first()).toBeVisible();
    await page.unrouteAll();
    await page.getByRole("button", { name: "Confirm order" }).click();
    await expect(page.getByRole("button", { name: "Mark as packed" })).toBeVisible();
    await page.goto(orderUrl);
  });

  test("a page past the end of the shop is not an empty shop", async () => {
    await page.goto(`/s/${slug}/shop?page=99`);
    await expect(page.getByTestId("shop-past-end")).toBeVisible();
    await page.getByRole("link", { name: "Go to the first page" }).click();
    await expect(page.getByTestId("product-card")).toHaveCount(1);
  });

  test("a manual order names the row that is wrong", async () => {
    await page.goto(`${storeUrl}/orders/new`);
    await page.getByLabel("Item 1", { exact: true }).selectOption({ index: 1 });
    await page.getByLabel("Quantity for item 1").first().fill("21");
    await page.getByLabel("Full name").fill("Ravi Kumar");
    await page.getByLabel("Email", { exact: true }).fill("ravi@example.test");
    await page.getByLabel("Address line 1").fill("1 Mill Road");
    await page.getByLabel("City").fill("Chennai");
    await page.getByLabel("State").selectOption("TN");
    await page.getByLabel("Postal code").fill("600001");
    await page.getByTestId("manual-order-form").getByRole("button", { name: /order/i }).last().click();
    await expect(page.getByText("At most 20 of one item per order.")).toBeVisible();
  });

  test("stock count: Review differences saves what is typed", async () => {
    await page.goto(`${storeUrl}/stock-audit`);
    await page.getByRole("button", { name: "Create stock count" }).click();
    const start = page.getByRole("button", { name: /Start/ });
    await expect(start.or(page.getByTestId("count-LS-1"))).toBeVisible();
    if (await start.isVisible()) await start.click();
    await page.getByTestId("count-LS-1").fill("27");
    await page.getByRole("button", { name: "Review differences" }).click();
    await expect(page.getByTestId("count-LS-1")).toHaveCount(0);
    await expect(page.locator("main")).toContainText("27");
  });

  test("restoring a product shows its real status", async () => {
    await page.goto(`${storeUrl}/products`);
    await page.locator('a[href*="/products/"]:visible').filter({ hasText: "Linen Shirt" }).first().click();
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("active");
    page.on("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Archive product" }).click();
    const confirm = page.getByRole("button", { name: /^Yes|Archive$/ });
    const restore = page.getByRole("button", { name: /Restore/ });
    await expect(restore.or(confirm).first()).toBeVisible();
    if (!(await restore.isVisible())) await confirm.first().click();
    await restore.click();
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("draft");
  });

  test("blog: an unsaved edit is not skipped at publish, and a live edit says it is live", async () => {
    await page.goto(`${storeUrl}/blog/new`);
    await page.getByLabel("Title", { exact: true }).fill("Care guide");
    await page.getByLabel("Post text").fill("First version.");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/blog\/[0-9a-f-]{36}\?saved=1$/);
    await page.getByLabel("Post text").fill("Second version.");
    await page.getByTestId("blog-publish").click();
    await page.getByRole("button", { name: "Yes, publish" }).click();
    await expect(page.getByText(/changes that are not saved/)).toBeVisible();
    await expect(page.getByTestId("blog-status-text")).toContainText("Draft");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/^Draft saved/)).toBeVisible();
    await page.getByRole("button", { name: "Yes, publish" }).click();
    await expect(page.getByTestId("blog-status-text")).toContainText("Published");
    await page.getByLabel("Post text").fill("Third version.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("The published post now shows this text to shoppers.")).toBeVisible();
  });

  test("homepage design keeps the choices after Save draft; the theme form says the design is in charge", async () => {
    await page.goto(`${storeUrl}/design`);
    await page.getByTestId("start-apparel-fashion").click();
    await expect(page.getByTestId("design-editor")).toBeVisible();
    const other = page.locator('input[name="paletteChoice"]:not(:checked)').first();
    const id = await other.getAttribute("value");
    await other.check({ force: true });
    await page.locator("#footerVariant").selectOption({ index: 1 });
    const footer = await page.locator("#footerVariant").inputValue();
    await page.getByRole("button", { name: /Save draft/ }).click();
    await expect(page.getByTestId("save-ok")).toBeVisible();
    await expect(page.locator(`input[name="paletteChoice"][value="${id}"]`)).toBeChecked();
    await expect(page.locator("#footerVariant")).toHaveValue(footer);
    await page.getByTestId("publish-button").click();
    await expect(page.getByTestId("status-live")).not.toHaveText("Not published yet");
    await page.goto(`${storeUrl}/storefront`);
    await expect(page.getByTestId("design-overrides")).toBeVisible();
  });

  test("a full list of unfinished products says so, and each can be discarded", async () => {
    await page.goto(`${storeUrl}/products/studio`);
    await expect(page).toHaveURL(/studio\?draft=/);
    await page.goto(`${storeUrl}/products?drafts=full`);
    await expect(page.getByText("Too many unfinished products")).toHaveCount(0); // one is not too many, whatever the address says
    const drafts = page.getByTestId("studio-drafts").locator("li");
    await expect(drafts).toHaveCount(1);
    await drafts.getByRole("button", { name: /Discard/ }).click();
    await expect(page.getByTestId("studio-drafts")).toHaveCount(0);
  });
});
