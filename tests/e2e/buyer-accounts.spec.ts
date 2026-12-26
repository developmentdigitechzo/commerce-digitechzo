import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const PW = "correct-horse-battery";

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`buyers-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  return page.url();
}

async function addActiveProduct(page: Page, storeUrl: string, name: string, price: string, sku: string) {
  await page.goto(`${storeUrl}/products/new`);
  await page.getByLabel("Product name").fill(name);
  await page.getByLabel(/Base price/).fill(price);
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\?created=1$/);
  const add = page.getByTestId("add-variant-form");
  await add.getByLabel("SKU").fill(sku);
  await add.getByLabel("Variant title").fill("Default");
  await add.getByLabel("Opening stock").fill("25");
  await add.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByTestId("variant-row")).toHaveCount(1);
}

async function publish(page: Page, storeUrl: string) {
  await page.goto(`${storeUrl}/settings`);
  await page.getByRole("checkbox", { name: /Cash on delivery/ }).check();
  await page.getByLabel("Flat shipping fee").fill("0");
  await page.getByLabel("Tax rate (%)").fill("0");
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
  const text = (await page.getByTestId("public-address").textContent()) ?? "";
  const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(text.trim());
  const slug = m?.[1] ?? m?.[2];
  if (!slug) throw new Error(`could not read slug from "${text}"`);
  await page.goto(storeUrl);
  await page.getByRole("button", { name: "Publish store" }).click();
  await expect(page.getByTestId("store-status")).toHaveText("Active");
  return slug;
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/**
 * One merchant + one published store per project. The shopper works on the store's own address
 * (<slug>.localhost:<port>, host mode), the merchant on the platform host: two different cookies.
 */
test.describe.serial("shopper account: sign up, confirm, order, wishlist, review; merchant moderates", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";
  let shop = ""; // http://<slug>.localhost:<port>
  const email = `shopper-${uid()}@example.test`;
  let orderNumber = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(180_000);
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    await addActiveProduct(page, storeUrl, "Handloom Scarf", "1499.00", "HS-B1");
    await addActiveProduct(page, storeUrl, "Cotton Kurta", "2499.00", "CK-B1");
    await addActiveProduct(page, storeUrl, "Brass Lamp", "899.00", "BL-B1");
    slug = await publish(page, storeUrl);
    shop = `http://${slug}.localhost:${PORT}`;
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("search, price filter, sort and the empty state work on the listing", async ({}, testInfo) => {
    await page.goto(`${shop}/shop`);
    await expect(page.getByTestId("product-card")).toHaveCount(3);
    await page.getByLabel("Search", { exact: true }).fill("scarf");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/q=scarf/);
    await expect(page.getByTestId("product-card")).toHaveCount(1);
    await expect(page.getByTestId("product-card")).toContainText("Handloom Scarf");

    await page.goto(`${shop}/shop`);
    await page.getByLabel("Min price").fill("1000");
    await page.getByLabel("Max price").fill("2000");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/min=1000/);
    await expect(page.getByTestId("product-card")).toHaveCount(1);
    await expect(page.getByTestId("product-card")).toContainText("Handloom Scarf");
    await expect(page.getByLabel("Min price")).toHaveValue("1000");

    await page.goto(`${shop}/shop?sort=price_asc`);
    await expect(page.getByTestId("product-card").first()).toContainText("Brass Lamp");
    await page.goto(`${shop}/shop?sort=price_desc`);
    await expect(page.getByTestId("product-card").first()).toContainText("Cotton Kurta");

    // Wildcards and junk are plain text; a bad price is ignored, never an error page.
    await page.goto(`${shop}/shop?q=%25`);
    await expect(page.getByText("No products match")).toBeVisible();
    await page.goto(`${shop}/shop?min=abc&max=-1`);
    await expect(page.getByTestId("product-card")).toHaveCount(3);
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-shop.png`, fullPage: true });
  });

  test("signed-out shopper is sent to sign in; sign-up confirms by link + password and signs in", async ({}, testInfo) => {
    await page.goto(`${shop}/account`);
    await expect(page).toHaveURL(/\/account\/login\?next=/);
    await expect(page.getByTestId("buyer-signin-form")).toBeVisible();
    // Wrong details: one generic message.
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("not-my-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("form-error")).toContainText("Email or password is incorrect");

    await page.goto(`${shop}/account/signup`);
    await page.getByRole("button", { name: "Create account" }).click(); // empty: browser/server validation, nothing created
    await page.getByLabel("Full name").fill("Asha Buyer");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PW);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-signup.png`, fullPage: true });
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByTestId("buyer-signup-done")).toContainText("Almost done");
    const link = await page.getByTestId("buyer-test-link").locator("a").getAttribute("href");
    expect(link).toMatch(new RegExp(`^http://${slug}\\.localhost:${PORT}/account/verify/[A-Za-z0-9_-]{20,}$`));

    // Not signed in yet.
    await page.goto(`${shop}/account`);
    await expect(page).toHaveURL(/\/account\/login/);

    await page.goto(link!);
    await page.getByLabel("Password").fill("wrong-password-1");
    await page.getByRole("button", { name: "Confirm email and sign in" }).click();
    await expect(page.getByTestId("form-error")).toBeVisible();
    await page.getByLabel("Password").fill(PW);
    await page.getByRole("button", { name: "Confirm email and sign in" }).click();
    await expect(page).toHaveURL(/\/account\?welcome=1$/);
    await expect(page.getByTestId("account-welcome")).toBeVisible();
    await expect(page.getByTestId("account-name")).toHaveText("Asha Buyer");
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-account.png`, fullPage: true });

    // The used link is dead.
    await page.goto(link!);
    await expect(page.getByTestId("buyer-token-dead")).toBeVisible();
    // The session cookie belongs to this store's address only: the platform-host path of the same store is signed out.
    await page.goto(`/s/${slug}/account`);
    await expect(page).toHaveURL(/\/account\/login/);
  });

  test("phone layout has the app-style bottom bar", async ({}, testInfo) => {
    await page.goto(`${shop}/`);
    const bar = page.getByTestId("bottom-bar");
    if (testInfo.project.name === "mobile") {
      await expect(bar).toBeVisible();
      for (const key of ["home", "shop", "wishlist", "cart", "account"]) {
        const box = await page.getByTestId(`bottom-${key}`).boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.width).toBeGreaterThanOrEqual(44);
      }
      await page.getByTestId("bottom-account").click();
      await expect(page.getByTestId("account-area")).toBeVisible();
    } else {
      await expect(bar).toBeHidden();
      await page.getByTestId("header-account").click();
      await expect(page.getByTestId("account-area")).toBeVisible();
    }
  });

  test("wishlist: save from the product page and the listing, see it in the account, remove it", async ({}, testInfo) => {
    await page.goto(`${shop}/products/handloom-scarf`);
    const toggle = page.getByTestId("wishlist-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toContainText("Saved to wishlist");
    await page.goto(`${shop}/shop`);
    await expect(page.getByRole("button", { name: "Remove Handloom Scarf from wishlist" })).toBeVisible();
    await page.getByRole("button", { name: "Save Brass Lamp to wishlist" }).click();
    await expect(page.getByRole("button", { name: "Remove Brass Lamp from wishlist" })).toBeVisible();
    await page.goto(`${shop}/account/wishlist`);
    await expect(page.getByTestId("wishlist-count")).toContainText("2 products");
    await expect(page.getByTestId("product-card")).toHaveCount(2);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-wishlist.png`, fullPage: true });
    await page.getByRole("button", { name: "Remove Brass Lamp from wishlist" }).click();
    await page.reload();
    await expect(page.getByTestId("product-card")).toHaveCount(1);
  });

  test("a heart tapped before signing in is saved on return, and a later removal stays removed", async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    const fresh = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, isMobile: u.isMobile, hasTouch: u.hasTouch });
    const p = await fresh.newPage();
    await p.goto(`${shop}/products/brass-lamp`);
    await expect(p.getByTestId("wishlist-toggle")).toBeEnabled();
    await p.waitForLoadState("networkidle");
    await p.getByTestId("wishlist-toggle").click();
    await expect(p).toHaveURL(/\/account\/login/);
    await p.getByLabel("Email").fill(email);
    await p.getByLabel("Password").fill(PW);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(p).toHaveURL(/\/products\/brass-lamp$/);
    await expect(p.getByTestId("wishlist-toggle")).toHaveAttribute("aria-pressed", "true");
    await p.getByTestId("wishlist-toggle").click();
    await expect(p.getByTestId("wishlist-toggle")).toHaveAttribute("aria-pressed", "false");
    await p.goto(`${shop}/account/wishlist`);
    await expect(p.getByTestId("product-card")).toHaveCount(1);
    await fresh.close();
  });

  test("saved address fills checkout; a signed-in COD order lands in order history", async ({}, testInfo) => {
    await page.goto(`${shop}/account/addresses`);
    await expect(page.getByTestId("account-empty")).toBeVisible();
    await page.getByTestId("add-address").click();
    await page.getByRole("button", { name: "Add address" }).click();
    await expect(page.getByTestId("buyer-address-form")).toBeVisible(); // empty form is not saved
    await page.getByLabel("Recipient name").fill("Asha Buyer");
    await page.getByLabel("Address line 1").fill("12 Test Street");
    await page.getByLabel("City").fill("Pune");
    await page.getByLabel("Postal code").fill("411001");
    await page.getByRole("button", { name: "Add address" }).click();
    await expect(page.getByTestId("address-saved")).toBeVisible();
    await expect(page.getByTestId("buyer-address")).toContainText("12 Test Street");
    await expect(page.getByTestId("buyer-address")).toContainText("Default");

    await page.goto(`${shop}/products/handloom-scarf`);
    await page.getByTestId("add-to-cart").click();
    await expect(page.getByTestId("add-message")).toContainText("Added to your cart");
    await page.goto(`${shop}/checkout`);
    await expect(page.getByLabel("Full name")).toHaveValue("Asha Buyer");
    await expect(page.getByLabel("Email")).toHaveValue(email);
    await expect(page.getByTestId("saved-address")).toBeVisible();
    await expect(page.getByLabel("Address line 1")).toHaveValue("12 Test Street");
    await expect(page.getByLabel("Postal code")).toHaveValue("411001");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-checkout.png`, fullPage: true });
    await page.getByTestId("place-order").click();
    await expect(page).toHaveURL(/\/order\/[A-Za-z0-9_-]{32}$/);
    await expect(page.getByTestId("order-total")).toHaveText("₹1,499.00");
    await expect(page.getByTestId("order-account-note")).toContainText("This order is in your account");
    orderNumber = (await page.getByTestId("order-number").textContent())!.replace("#", "");

    await page.goto(`${shop}/account/orders`);
    await expect(page.getByTestId("buyer-orders-count")).toContainText("1 order");
    await expect(page.getByTestId("buyer-order-row")).toContainText(`Order #${orderNumber}`);
    await page.getByTestId("buyer-order-row").click();
    await expect(page).toHaveURL(new RegExp(`/account/orders/${orderNumber}$`));
    await expect(page.getByTestId("buyer-order")).toContainText("Handloom Scarf");
    await expect(page.getByTestId("buyer-order")).toContainText("₹1,499.00");
    await expect(page.getByTestId("buyer-order")).toContainText("Placed, waiting for the store to confirm");
    await expect(page.getByTestId("cancel-request")).toBeVisible(); // not shipped yet: a request is possible
    // Not delivered: no review link yet, and the product page says why.
    await expect(page.getByTestId("review-link")).toHaveCount(0);
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-order.png`, fullPage: true });
    await page.goto(`${shop}/products/handloom-scarf`);
    await expect(page.getByTestId("review-not-eligible")).toBeVisible();
    await expect(page.getByTestId("review-form")).toHaveCount(0);
    await expect(page.getByTestId("reviews-empty")).toBeVisible();
  });

  test("merchant sees the customer and marks the order delivered", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/customers`);
    await expect(page.getByTestId("customers-count")).toContainText("1 customer");
    await page.getByLabel("Search customers").fill("shopper-");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByTestId("customers-count")).toContainText("1 customer");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-merchant-customers.png`, fullPage: true });
    await page.getByRole("link", { name: "Asha Buyer" }).first().click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("customer-order-count")).toHaveText("1");
    await expect(page.getByTestId("customer-totals")).toContainText("₹1,499.00");
    await expect(page.getByTestId("customer-account")).toContainText("Yes, since");
    await expect(page.getByTestId("customer-consent")).toContainText("Has not agreed to offers");
    expect(await noSideScroll(page)).toBe(true);

    await page.goto(`${storeUrl}/orders`);
    await page.getByRole("link", { name: new RegExp(`#${orderNumber}`) }).first().click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
    for (const label of ["Confirm order", "Mark as packed", "Mark as shipped", "Mark as delivered"]) {
      await page.getByRole("button", { name: label }).click();
      await expect(page.getByRole("button", { name: label })).toHaveCount(0);
    }
    await expect(page.getByTestId("order-actions")).not.toContainText("Mark as delivered");
  });

  test("delivered order can be reviewed; the review is public only after the merchant approves it", async ({}, testInfo) => {
    await page.goto(`${shop}/account/orders/${orderNumber}`);
    await expect(page.getByTestId("buyer-order")).toContainText("Delivered");
    await expect(page.getByTestId("cancel-request")).toHaveCount(0);
    await page.getByTestId("review-link").first().click();
    await expect(page).toHaveURL(/\/products\/handloom-scarf#reviews$/);
    const form = page.getByTestId("review-form");
    await expect(form).toBeVisible();
    await form.locator("fieldset label").nth(4).click(); // 5 stars
    await expect(form.locator('input[name="rating"][value="5"]')).toBeChecked();
    await form.getByLabel("Your review (optional)").fill("Soft, warm and exactly as described.");
    await form.getByRole("button", { name: "Send review" }).click();
    await expect(page.getByTestId("form-ok")).toContainText("appears here once the store approves it");
    await page.reload();
    await expect(page.getByTestId("my-review-status")).toContainText("Waiting for the store");
    await expect(page.getByTestId("review-list")).toHaveCount(0);
    await expect(page.getByTestId("review-average")).toHaveCount(0);

    // Merchant: the review waits in the queue; approve it.
    await page.goto(`${storeUrl}/reviews`);
    await expect(page.getByTestId("review-row")).toHaveCount(1);
    await expect(page.getByTestId("review-row")).toContainText("Soft, warm and exactly as described.");
    await expect(page.getByTestId("review-row")).toContainText("Asha B.");
    await expect(page.getByTestId("review-row")).not.toContainText(email);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-merchant-reviews.png`, fullPage: true });
    await page.getByTestId("review-approved").getByRole("button").click();
    await expect(page.getByTestId("review-row")).toHaveCount(0); // left the "waiting" list
    await page.goto(`${storeUrl}/reviews?status=approved`);
    await expect(page.getByTestId("review-status")).toContainText("Published on the product page.");

    // Public product page (a signed-out visitor on the platform-host path sees it too).
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await expect(page.getByTestId("review-average")).toContainText("5.0 out of 5, from 1 review");
    await expect(page.getByTestId("review-list")).toContainText("Soft, warm and exactly as described.");
    await expect(page.getByTestId("review-list")).toContainText("Asha B.");
    await expect(page.getByTestId("review-list")).toContainText("Verified purchase");
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-product-reviews.png`, fullPage: true });
    // The other product still has no rating at all.
    await page.goto(`/s/${slug}/products/cotton-kurta`);
    await expect(page.getByTestId("reviews-empty")).toBeVisible();
  });

  test("buy again, offers switch, password change and sign out", async ({}, testInfo) => {
    await page.goto(`${shop}/account/orders/${orderNumber}`);
    await page.getByTestId("buy-again").click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByTestId("cart-lines")).toContainText("Handloom Scarf");

    await page.goto(`${shop}/account/profile`);
    await expect(page.getByTestId("buyer-email")).toHaveText(email);
    const consent = page.getByTestId("buyer-consent-form");
    await consent.getByRole("checkbox").check();
    await consent.getByRole("button").click();
    await expect(consent.getByTestId("form-ok")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("buyer-consent-form").getByRole("checkbox")).toBeChecked();
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-profile.png`, fullPage: true });

    await page.goto(`${storeUrl}/customers`);
    await page.getByRole("link", { name: "Asha Buyer" }).first().click();
    await expect(page.getByTestId("customer-consent")).toContainText("Agreed to email offers");
    await expect(page.getByTestId("customer-reviews")).toContainText("Published");

    await page.goto(`${shop}/account/profile`);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/account\/login/);
    await page.goto(`${shop}/account/orders`);
    await expect(page).toHaveURL(/\/account\/login\?next=/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PW);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);
    await expect(page.getByTestId("buyer-order-row")).toHaveCount(1);
  });
});
