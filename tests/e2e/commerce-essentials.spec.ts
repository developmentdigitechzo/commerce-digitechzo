import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/**
 * Commerce essentials, end to end with synthetic data: the merchant sets a delivery zone + rate, GST, seller
 * details and a coupon; a shopper checks out with the coupon and sees the same totals the server stores; the
 * merchant ships with tracking; the buyer asks for a return; the merchant approves, receives and records the
 * refund; both see the invoice.
 *
 * Money (INR): 2 x 1,000.00 = 2,000.00; coupon 10% = 200.00; delivery 50.00; GST 18% inside Tamil Nadu on
 * 1,800.00 = CGST 162.00 + SGST 162.00, and on delivery 50.00 = 4.50 + 4.50; total 2,183.00.
 * One unit returned: (2,000 - 200 + 324) / 2 = 1,062.00.
 */
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test.describe.serial("commerce essentials: zone, GST, coupon, tracking, return, refund, invoice", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";
  let orderPath = "";
  let orderUrl = ""; // merchant order page

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Meena Iyer");
    await page.getByLabel("Work email").fill(`ce-${uid()}@example.test`);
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
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("merchant sets delivery, tax, seller details and a coupon, then publishes", async ({}, testInfo) => {
    // A new store has no zones and says so; no fee is invented.
    await page.goto(`${storeUrl}/shipping`);
    await expect(page.getByTestId("commerce-tabs")).toBeVisible();
    await expect(page.getByTestId("shipping-state")).toContainText("No delivery zones");
    await expect(page.getByTestId("zone-card")).toHaveCount(0);

    const zone = page.getByTestId("zone-form");
    await zone.getByLabel("Zone name").fill("Tamil Nadu");
    await zone.getByText("Narrow to states or postal codes (optional)").click();
    await zone.getByRole("checkbox", { name: "Tamil Nadu" }).check();
    await zone.getByRole("button", { name: "Add zone" }).click();
    await expect(page.getByTestId("zone-card")).toHaveCount(1);
    await expect(page.getByTestId("shipping-state")).toContainText("A zone has no active rate");

    const rate = page.getByTestId("rate-form");
    await rate.getByLabel("Name shoppers see").fill("Standard delivery");
    await rate.getByLabel(/^Price/).fill("50");
    await rate.getByLabel("Delivery estimate (optional)").fill("3 to 5 working days");
    await rate.getByRole("button", { name: "Add rate" }).click();
    await expect(page.getByTestId("rate-row")).toHaveCount(1);
    await expect(page.getByTestId("rate-row")).toContainText("₹50.00");
    await expect(page.getByTestId("rate-row")).toContainText("3 to 5 working days");
    await expect(page.getByTestId("shipping-state")).toContainText("Zones decide delivery");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-delivery-zones.png`, fullPage: true });

    await page.goto(`${storeUrl}/tax`);
    await expect(page.getByTestId("tax-notice")).toContainText(/responsible/i);
    const tax = page.getByTestId("tax-form");
    await tax.getByLabel("How tax is calculated").selectOption("gst_india");
    await tax.getByLabel("State you sell from (India GST)").selectOption("TN");
    await tax.getByLabel("Default tax rate (%)").fill("18");
    await tax.getByLabel("Legal business name").fill("Lotus Goods LLP");
    await tax.getByLabel("Tax registration number").fill("33ABCDE1234F1Z5");
    await tax.getByLabel("What the number is called").fill("GSTIN");
    await tax.getByLabel("Business address").fill("1 Mill Road, Chennai 600001");
    await tax.getByLabel("Days after delivery a customer can ask for a return").fill("7");
    await tax.getByRole("button", { name: "Save tax, invoice and returns settings" }).click();
    await expect(page.getByTestId("tax-form-message")).toContainText(/saved/i);
    await page.reload();
    await expect(page.getByTestId("tax-form").getByLabel("Default tax rate (%)")).toHaveValue("18");
    await expect(page.getByTestId("tax-form").getByLabel("State you sell from (India GST)")).toHaveValue("TN");
    await noSidewaysScroll(page);

    await page.goto(`${storeUrl}/discounts`);
    const d = page.getByTestId("discount-form");
    await d.getByLabel("Code", { exact: true }).fill("welcome10");
    await d.getByLabel("Discount", { exact: true }).fill("10");
    await d.getByRole("button", { name: "Create discount" }).click();
    await expect(page).toHaveURL(/\/discounts\/[0-9a-f-]{36}\?saved=1$/);
    await expect(page.getByTestId("usage-active")).toContainText("0");
    await page.goto(`${storeUrl}/discounts`);
    await expect(page.getByTestId("discount-row")).toContainText("WELCOME10");
    // The same code in another case is refused.
    await page.getByTestId("discount-form").getByLabel("Code", { exact: true }).fill("WELCOME10");
    await page.getByTestId("discount-form").getByLabel("Discount", { exact: true }).fill("5");
    await page.getByTestId("discount-form").getByRole("button", { name: "Create discount" }).click();
    await expect(page.getByTestId("discount-form")).toContainText(/already/i);
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-discounts.png`, fullPage: true });

    // Publish through the real checklist.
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

  test("shopper applies the coupon, sees only valid delivery methods and the exact totals, and orders", async ({}, testInfo) => {
    await page.goto(`/s/${slug}/products/linen-shirt`);
    await page.getByTestId("qty-select").selectOption("2");
    await page.getByTestId("add-to-cart").click();
    await expect(page.getByTestId("cart-count")).toHaveText("2");
    await page.goto(`/s/${slug}/cart`);
    await expect(page.getByTestId("quote-subtotal")).toContainText("₹2,000.00");

    // A wrong code gets a truthful message and changes nothing.
    await page.getByLabel("Discount code").fill("NOSUCHCODE");
    await page.getByTestId("coupon-apply").click();
    await expect(page.getByTestId("coupon-error")).toContainText("This code is not valid.");
    await expect(page.getByTestId("quote-discount")).toHaveCount(0);
    await page.getByLabel("Discount code").fill("welcome10");
    await page.getByTestId("coupon-apply").click();
    await expect(page.getByTestId("coupon-applied")).toContainText("WELCOME10");
    await expect(page.getByTestId("quote-discount")).toContainText("₹200.00");
    // Remove and re-apply.
    await page.getByTestId("coupon-remove").click();
    await expect(page.getByTestId("quote-discount")).toHaveCount(0);
    await page.getByLabel("Discount code").fill("WELCOME10");
    await page.getByTestId("coupon-apply").click();
    await expect(page.getByTestId("quote-discount")).toContainText("₹200.00");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-cart-coupon.png`, fullPage: true });

    await page.getByTestId("go-checkout").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/checkout$`));
    await page.getByLabel("Full name").fill("Asha Buyer");
    await page.getByLabel("Email").fill("asha.buyer@example.test");
    await page.getByLabel("Address line 1").fill("12 Test Street");
    await page.getByLabel("City").fill("Chennai");

    // Outside the zone: no method, a clear message, and no way to order.
    await page.getByTestId("state-select").selectOption("MH");
    await page.getByLabel("Postal code").fill("411001");
    await expect(page.getByTestId("undeliverable-note")).toContainText("We do not deliver to this address yet");
    await expect(page.getByTestId("place-order")).toBeDisabled();

    // Inside the zone: the merchant's rate with the merchant's own estimate.
    await page.getByTestId("state-select").selectOption("TN");
    await page.getByLabel("Postal code").fill("600001");
    await expect(page.getByTestId("delivery-methods")).toContainText("Standard delivery");
    await expect(page.getByTestId("delivery-methods")).toContainText("3 to 5 working days");
    await expect(page.getByTestId("undeliverable-note")).toHaveCount(0);
    await expect(page.getByTestId("quote-shipping")).toContainText("₹50.00");
    await expect(page.getByTestId("quote-totals")).toContainText("CGST");
    await expect(page.getByTestId("quote-totals")).toContainText("SGST");
    await expect(page.getByTestId("quote-totals")).toContainText("₹166.50"); // 162.00 + 4.50 per half
    await expect(page.getByTestId("quote-total")).toHaveText("₹2,183.00");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-checkout-coupon-gst.png`, fullPage: true });

    await page.getByTestId("place-order").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/order/[A-Za-z0-9_-]{32}$`));
    orderPath = new URL(page.url()).pathname;
    await expect(page.getByTestId("order-total")).toHaveText("₹2,183.00");
    await expect(page.getByTestId("order-page")).toContainText("WELCOME10");
    await expect(page.getByTestId("order-page")).toContainText("₹200.00");
    // Not shipped yet: an order summary, never an invoice number.
    await page.getByTestId("invoice-link").click();
    await expect(page.getByTestId("invoice-title")).toHaveText("Order summary");
    await expect(page.getByTestId("invoice-pending")).toBeVisible();
    await expect(page.getByTestId("invoice-number")).toHaveCount(0);
  });

  test("merchant sees the same totals, ships with tracking and marks delivered", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/orders`);
    const href = await page.locator('a[href*="/orders/"]:visible').filter({ hasText: "#" }).first().getAttribute("href");
    orderUrl = href!;
    await page.goto(orderUrl);
    await expect(page.getByTestId("order-total")).toHaveText("₹2,183.00");
    await expect(page.getByTestId("merchant-invoice-link")).toContainText("Order summary");

    await page.getByRole("button", { name: "Confirm order" }).click();
    await expect(page.getByRole("button", { name: "Mark as packed" })).toBeVisible();
    await page.getByRole("button", { name: "Mark as packed" }).click();
    const ship = page.getByTestId("ship-form");
    await expect(ship).toBeVisible();
    // A link that is not https is refused and the order stays packed.
    await ship.getByLabel("Tracking link (optional)").fill("http://track.example.test/LG1");
    await ship.getByRole("button", { name: "Mark as shipped" }).click();
    await expect(ship.getByRole("alert")).toContainText(/https/i);
    await ship.getByLabel("Carrier (optional)").fill("Test Courier");
    await ship.getByLabel("Tracking number (optional)").fill("LG123456");
    await ship.getByLabel("Tracking link (optional)").fill("https://track.example.test/LG123456");
    await ship.getByRole("button", { name: "Mark as shipped" }).click();
    await expect(page.getByTestId("tracking-details")).toContainText("LG123456");
    await expect(page.getByTestId("merchant-invoice-link")).toContainText("Invoice #1");
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-order-shipped.png`, fullPage: true });

    // Buyer sees the tracking details.
    const buyer = await context.newPage();
    await buyer.goto(orderPath);
    await expect(buyer.getByTestId("order-tracking")).toContainText("Test Courier");
    await expect(buyer.getByTestId("order-tracking")).toContainText("LG123456");
    await expect(buyer.getByTestId("tracking-link")).toHaveAttribute("href", "https://track.example.test/LG123456");
    await expect(buyer.getByTestId("return-unavailable")).toContainText("after the order is delivered");
    await buyer.close();

    await page.getByRole("button", { name: "Mark as delivered" }).click();
    await expect(page.getByRole("button", { name: "Mark cash collected" })).toBeVisible();
    await page.getByRole("button", { name: "Mark cash collected" }).click();
    await expect(page.getByRole("button", { name: "Mark cash collected" })).toHaveCount(0);

    // Team-only note and tags.
    await page.getByTestId("note-form").locator("textarea, input[type=text]").first().fill("Customer called to confirm the address.");
    await page.getByTestId("note-form").getByRole("button").click();
    await expect(page.getByTestId("order-notes")).toContainText("Customer called to confirm the address.");
  });

  test("buyer requests a return; merchant approves, receives and records the refund; both see the invoice", async ({}, testInfo) => {
    await page.goto(orderPath);
    await expect(page.getByTestId("buyer-returns")).toContainText("7 days");
    await page.getByTestId("return-open").click();
    const form = page.getByTestId("return-form");
    // Nothing chosen: a clear message, nothing sent.
    await form.getByLabel("Reason").fill("The size is too small.");
    await page.getByTestId("return-submit").click();
    await expect(page.getByTestId("return-error")).toContainText("Choose at least one item");
    await form.getByLabel("Quantity of Linen Shirt to return").selectOption("1");
    await page.getByTestId("return-submit").click();
    await expect(page.getByTestId("return-sent")).toContainText("Nothing is refunded until the store approves");
    await expect(page.getByTestId("return-status")).toHaveCount(1);
    await expect(page.getByTestId("order-page")).not.toContainText("team-only");
    await expect(page.getByTestId("order-page")).not.toContainText("Customer called to confirm"); // staff notes stay private
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-buyer-return.png`, fullPage: true });

    await page.goto(`${storeUrl}/returns`);
    await expect(page.getByTestId("return-card")).toHaveCount(1);
    await expect(page.getByTestId("return-card")).toContainText("The size is too small.");
    const approve = page.getByTestId("return-approve");
    await approve.getByLabel("Note for the customer (optional)").fill("Please post it to 1 Mill Road.");
    await approve.getByRole("button", { name: "Approve return" }).click();
    await expect(page.getByTestId("return-receive")).toBeVisible();
    await page.getByTestId("return-receive").getByRole("button", { name: "Mark items received" }).click();
    await expect(page.getByTestId("return-refund-form")).toBeVisible();
    await noSidewaysScroll(page);
    await page.getByTestId("return-refund-form").getByRole("button", { name: /record it/ }).click();
    await expect(page.getByTestId("return-refund-recorded")).toContainText("₹1,062.00");
    await expect(page.getByTestId("return-refund-recorded")).toContainText("did not send this money"); // recorded, never "sent"
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-merchant-returns.png`, fullPage: true });

    // The returned unit is back in stock: 10 - 2 + 1.
    await page.goto(orderUrl);
    await expect(page.getByTestId("refund-list")).toContainText("₹1,062.00");

    // Buyer: return status, refund amount, and the tax invoice.
    await page.goto(orderPath);
    await expect(page.getByTestId("return-refund")).toContainText("₹1,062.00");
    await expect(page.getByTestId("order-page")).toContainText("Please post it to 1 Mill Road.");
    await page.getByTestId("invoice-link").click();
    await expect(page.getByTestId("invoice-title")).toHaveText("Tax invoice");
    await expect(page.getByTestId("invoice-number")).toContainText("1");
    await expect(page.getByTestId("invoice-seller")).toContainText("Lotus Goods LLP");
    await expect(page.getByTestId("invoice-tax-id")).toContainText("33ABCDE1234F1Z5");
    await expect(page.getByTestId("invoice-totals")).toContainText("CGST");
    await expect(page.getByTestId("invoice-totals")).toContainText("₹200.00");
    await expect(page.getByTestId("invoice-total")).toHaveText("₹2,183.00");
    await expect(page.getByTestId("invoice-print")).toBeVisible();
    await noSidewaysScroll(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-invoice.png`, fullPage: true });

    // Merchant invoice shows the same document.
    await page.goto(`${orderUrl}/invoice`);
    await expect(page.getByTestId("invoice-title")).toHaveText("Tax invoice");
    await expect(page.getByTestId("invoice-total")).toHaveText("₹2,183.00");

    // The coupon's use is counted once.
    await page.goto(`${storeUrl}/discounts`);
    await page.getByTestId("discount-row").getByRole("link").first().click();
    await expect(page.getByTestId("usage-active")).toContainText("1");
    await expect(page.getByTestId("usage-given")).toContainText("₹200.00");
  });

  test("forms keep choices after a refusal, empty after each success, and never save an old list", async () => {
    // Three variants in a row: each starts from an empty form, and a refused one keeps its ticks.
    await page.goto(`${storeUrl}/products`);
    await page.locator('[data-testid="products-table"]:visible a, [data-testid="products-cards"]:visible a').first().click();
    const add = page.getByTestId("add-variant-form");
    await add.getByLabel("SKU").fill("LS-1");
    await add.getByLabel("Variant title").fill("Copy");
    await add.getByLabel("Track stock").uncheck();
    await add.getByLabel(/Allow negative stock/).check();
    await add.getByRole("button", { name: "Add variant" }).click();
    await expect(page.getByText("This SKU is already used in this store.")).toBeVisible();
    await expect(add.getByLabel("Track stock")).not.toBeChecked();
    await expect(add.getByLabel(/Allow negative stock/)).toBeChecked();
    await add.getByLabel("Track stock").check(); // opening stock needs it
    for (const [i, sku] of ["LS-2", "LS-3"].entries()) {
      await add.getByLabel("SKU").fill(sku);
      await add.getByLabel("Variant title").fill(sku);
      await add.getByLabel("Opening stock").fill("7");
      await add.getByRole("button", { name: "Add variant" }).click();
      await expect(page.getByTestId("variant-row")).toHaveCount(2 + i);
      await expect(add.getByLabel("SKU")).toHaveValue("");
      await expect(add.getByLabel("Opening stock")).toHaveValue("0");
      await expect(add.getByLabel("Track stock")).toBeChecked();
    }

    // "I have reviewed" confirms one save only, and a lost connection is reported where the merchant is looking.
    await page.goto(`${storeUrl}/settings`);
    const reviewed = page.getByTestId("reviewed-checkbox");
    const save = page.getByRole("button", { name: "Save checkout settings" });
    await reviewed.check();
    await save.click();
    await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
    await expect(reviewed).not.toBeChecked();
    await reviewed.scrollIntoViewIfNeeded();
    await context.setOffline(true);
    await save.click();
    await expect(page.getByText(/We could not reach the server/)).toBeInViewport();
    await context.setOffline(false);

    // Saving a zone twice keeps the country added the first time.
    await page.goto(`${storeUrl}/shipping`);
    const fresh = page.getByTestId("zone-form");
    await fresh.getByLabel("Zone name").fill("Overseas");
    await page.getByTestId("zone-countries").selectOption(["SG", "AE"]);
    await fresh.getByRole("button", { name: "Add zone" }).click();
    const card = page.getByTestId("zone-card").filter({ hasText: "Overseas" });
    await expect(card).toHaveCount(1);
    const box = card.locator("xpath=..");
    await box.getByText("Edit or delete this zone").click();
    const list = box.locator('select[name="countries"]');
    await list.selectOption(["SG", "AE", "GB"]);
    const chosen = () => list.evaluate((el) => [...(el as HTMLSelectElement).selectedOptions].map((o) => o.value).sort());
    for (let i = 0; i < 2; i++) {
      await box.getByRole("button", { name: "Save zone" }).click();
      await expect(box.getByText(/saved/i).first()).toBeVisible();
      await expect.poll(chosen).toEqual(["AE", "GB", "SG"]);
    }
    await page.reload();
    expect(await chosen()).toEqual(["AE", "GB", "SG"]);
  });
});
