import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`co-${uid()}@example.test`);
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

async function readSlug(page: Page, storeUrl: string): Promise<string> {
  await page.goto(`${storeUrl}/storefront`);
  const text = (await page.getByTestId("public-address").textContent()) ?? "";
  const m = /\/s\/([a-z0-9-]+)$|\/\/([a-z0-9-]+)\.localhost/.exec(text.trim());
  const slug = m?.[1] ?? m?.[2];
  if (!slug) throw new Error(`could not read slug from "${text}"`);
  return slug;
}

async function saveSettings(page: Page, storeUrl: string, opts: { cod: boolean; shipping?: string; tax?: string; reviewed?: boolean }) {
  await page.goto(`${storeUrl}/settings`);
  const cod = page.getByRole("checkbox", { name: /Cash on delivery/ });
  if (opts.cod) await cod.check();
  else await cod.uncheck();
  if (opts.shipping !== undefined) await page.getByLabel("Flat shipping fee").fill(opts.shipping);
  if (opts.tax !== undefined) await page.getByLabel("Tax rate (%)").fill(opts.tax);
  if (opts.reviewed) await page.getByTestId("reviewed-checkbox").check();
  await page.getByRole("button", { name: "Save checkout settings" }).click();
  await expect(page.getByText(/Checkout settings saved/)).toBeVisible();
}

/**
 * One signup per project (sign-up is rate limited per IP across the run). Serial: the first test sets
 * the store up and PUBLISHES it through the real checklist; later tests use the public storefront.
 */
test.describe.serial("checkout: publish an active store, buy with cash on delivery, see it in orders", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";
  let orderPath = ""; // the buyer's private order link, captured at checkout

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    await addActiveProduct(page, storeUrl, "Handloom Scarf", "1499.00", "HS-1", "3");
    await addActiveProduct(page, storeUrl, "Cotton Kurta", "2499.00", "CK-1", "40");
    slug = await readSlug(page, storeUrl);
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("checklist is truthful and the merchant can publish once real setup is done", async ({}, testInfo) => {
    // Nothing is complete just because defaults exist.
    await page.goto(storeUrl);
    await expect(page.getByTestId("checklist-payments")).toContainText("Not started");
    await expect(page.getByTestId("checklist-shipping_tax")).toContainText("Not started");
    await expect(page.getByTestId("checklist-policies")).toContainText("Not started");
    await expect(page.getByTestId("checklist-payments_online")).toContainText("Planned");
    await expect(page.getByRole("button", { name: "Publish store" })).toBeDisabled();

    // Settings: online payment is labelled planned/unavailable; defaults are off.
    await page.goto(`${storeUrl}/settings`);
    await expect(page.getByRole("checkbox", { name: /Cash on delivery/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Online payment/ })).toBeDisabled();
    await expect(page.getByTestId("planned-list")).toContainText("GST invoices");
    await expect(page.getByTestId("planned-list")).toContainText("Couriers");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-checkout-settings.png`, fullPage: true });

    // Invalid money is refused with a message, nothing saved.
    await page.getByLabel("Flat shipping fee").fill("abc");
    await page.getByRole("button", { name: "Save checkout settings" }).click();
    await expect(page.getByText("Enter an amount like 49 or 49.50.")).toBeVisible();

    // Saving the numbers alone does not complete "Shipping and tax": the merchant must confirm the review.
    await saveSettings(page, storeUrl, { cod: true, shipping: "50", tax: "18" });
    await page.goto(storeUrl);
    await expect(page.getByTestId("checklist-payments")).toContainText("Complete");
    await expect(page.getByTestId("checklist-shipping_tax")).toContainText("Not started");
    await saveSettings(page, storeUrl, { cod: true, shipping: "50", tax: "18", reviewed: true });
    await page.goto(`${storeUrl}/settings`);
    await expect(page.getByLabel("Flat shipping fee")).toHaveValue("50.00");
    await page.goto(storeUrl);
    await expect(page.getByTestId("checklist-shipping_tax")).toContainText("Complete");

    // Policies: placeholder text cannot be published; the merchant's own wording can.
    await page.goto(`${storeUrl}/storefront`);
    for (const title of ["Returns and refunds", "Privacy", "Terms of sale"]) {
      const d = page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
      await d.locator("summary").click();
      await d.getByLabel("Page text").fill(`# ${title}\nThis is the merchant's own synthetic test wording.`);
      await d.getByLabel("Published").check();
      await d.getByRole("button", { name: "Save page" }).click();
      await expect(d.getByText("Saved and published.")).toBeVisible();
    }

    await page.goto(storeUrl);
    await expect(page.getByTestId("checklist-policies")).toContainText("Complete");
    await expect(page.getByTestId("checklist-payments_online")).toContainText("Planned"); // no provider: never complete
    await expect(page.getByTestId("publish-blockers")).toHaveCount(0);
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("store-status")).toHaveText("Active");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-store-published.png`, fullPage: true });
  });

  test("shopper: no dead buy button without a payment method; with COD on, Add to cart works with quantity limited by stock", async () => {
    // Turn COD off: the live product page says so and offers no button.
    await saveSettings(page, storeUrl, { cod: false });
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await expect(page.getByTestId("buy-area")).toContainText("Ordering is not available yet");
    await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
    // Back on.
    await saveSettings(page, storeUrl, { cod: true });
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await expect(page.getByTestId("product-title")).toHaveText("Handloom Scarf");
    await expect(page.getByTestId("qty-select").locator("option")).toHaveCount(3); // only 3 in stock
    await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  });

  test("shopper places a COD order on the public storefront (path mode); the cart revalidates against the server", async ({}, testInfo) => {
    await page.goto(`/s/${slug}/products/handloom-scarf`);
    await page.getByTestId("qty-select").selectOption("2");
    await page.getByTestId("add-to-cart").click();
    await expect(page.getByTestId("add-message")).toContainText("Added to your cart (2 in cart)");
    await expect(page.getByTestId("cart-count")).toHaveText("2");

    // Tamper with the browser cart: prices in storage are ignored, the server prices everything.
    await page.evaluate((s) => {
      const k = `dtz-cart:v1:${s}`;
      const lines = JSON.parse(localStorage.getItem(k) ?? "[]");
      lines[0].unitPriceMinor = 1;
      localStorage.setItem(k, JSON.stringify(lines));
    }, slug);

    await page.getByTestId("view-cart-link").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/cart$`));
    await expect(page.getByTestId("cart-lines")).toContainText("Handloom Scarf");
    // 2 x 1,499.00 = 2,998.00; shipping 50.00; tax 18% on (2,998 + 50) = 548.64; total 3,596.64.
    await expect(page.getByTestId("line-total")).toHaveText("₹2,998.00");
    await expect(page.getByTestId("quote-total")).toHaveText("₹3,596.64");
    await expect(page.getByTestId("quote-totals")).toContainText("₹50.00");
    await expect(page.getByTestId("quote-totals")).toContainText("Tax (18%)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-cart.png`, fullPage: true });

    // Quantity controls: server answers every change.
    await page.getByRole("button", { name: /Increase quantity/ }).click();
    await expect(page.getByTestId("line-qty")).toHaveText("3");
    await expect(page.getByRole("button", { name: /Increase quantity/ })).toBeDisabled(); // stock 3
    await page.getByRole("button", { name: /Decrease quantity/ }).click();
    await expect(page.getByTestId("line-qty")).toHaveText("2");
    await expect(page.getByTestId("quote-total")).toHaveText("₹3,596.64");

    // A stale cart asking for too many gets a truthful per-line problem and a fix.
    await page.evaluate((s) => {
      const k = `dtz-cart:v1:${s}`;
      const lines = JSON.parse(localStorage.getItem(k) ?? "[]");
      lines[0].quantity = 9;
      localStorage.setItem(k, JSON.stringify(lines));
      window.dispatchEvent(new Event("dtz-cart-change"));
    }, slug);
    await expect(page.getByTestId("line-problem")).toContainText("Only 3 left");
    await expect(page.getByTestId("fix-items-note")).toBeVisible();
    await page.getByTestId("reduce-qty").click();
    await expect(page.getByTestId("line-problem")).toHaveCount(0);
    await page.getByRole("button", { name: /Decrease quantity/ }).click();
    await expect(page.getByTestId("line-qty")).toHaveText("2");

    await page.getByTestId("go-checkout").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/checkout$`));
    await expect(page.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: /Pay online/ })).toHaveCount(0); // no provider: never offered
    await expect(page.getByLabel(/Send me news and offers/)).not.toBeChecked();

    // Validation keeps input and points at fields; nothing is ordered.
    await page.getByLabel("Full name").fill("Asha Buyer");
    await page.getByTestId("place-order").click();
    await expect(page.getByText("Enter an email address or a phone number.")).toBeVisible();
    await expect(page.getByLabel("Full name")).toHaveValue("Asha Buyer");

    await page.getByLabel("Email").fill("asha.buyer@example.test");
    await page.getByLabel("Phone").fill("+91 98765 43210");
    await page.getByLabel("Address line 1").fill("12 Test Street");
    await page.getByLabel("City").fill("Pune");
    await page.getByLabel("Postal code").fill("411001");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-checkout.png`, fullPage: true });
    // Double click must create exactly one order.
    await page.getByTestId("place-order").dblclick();

    await expect(page).toHaveURL(new RegExp(`/s/${slug}/order/[A-Za-z0-9_-]{32}$`));
    orderPath = new URL(page.url()).pathname;
    expect(page.url()).not.toMatch(/asha|example\.test|\?n=/); // nothing about the buyer is in the link
    await expect(page.getByTestId("order-headline-title")).toHaveText("Order placed, pay on delivery");
    await expect(page.getByTestId("order-payment")).toContainText("Pay on delivery (nothing paid yet)");
    await expect(page.getByTestId("order-total")).toHaveText("₹3,596.64");
    await expect(page.getByTestId("no-messages-note")).toContainText("does not send email or WhatsApp");
    await expect(page.getByTestId("order-page")).not.toContainText(/Payment confirmed|Cash received|: Paid/);
    const number = (await page.getByTestId("order-number").textContent())!.replace("#", "");
    expect(Number(number)).toBeGreaterThanOrEqual(1001);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-order-confirmation.png`, fullPage: true });

    // Cart is empty after ordering; reload keeps showing the persisted order.
    await expect(page.getByTestId("cart-link")).toHaveAttribute("aria-label", "Cart, empty");
    await page.reload();
    await expect(page.getByTestId("order-number")).toHaveText(`#${number}`);

    // The private link works in a brand-new tab with no stored proof (it IS the proof); a changed token reveals nothing.
    const fresh = await context.newPage();
    await fresh.goto(`${orderPath}`);
    await expect(fresh.getByTestId("order-number")).toHaveText(`#${number}`);
    await fresh.goto(`${orderPath.slice(0, -1)}${orderPath.endsWith("A") ? "B" : "A"}`);
    await expect(fresh.getByTestId("order-lookup")).toBeVisible();
    await expect(fresh.getByTestId("lookup-error")).toContainText("We could not find an order with those details.");
    // Lost the link: the fallback needs number + email, rejects a wrong proof, and shows status without the address.
    await fresh.goto(`/s/${slug}/order?n=${number}`);
    await expect(fresh.getByTestId("order-lookup")).toBeVisible();
    await fresh.getByLabel("Email or phone used at checkout").fill("someone.else@example.test");
    await fresh.getByRole("button", { name: "Find order" }).click();
    await expect(fresh.getByTestId("lookup-error")).toContainText("We could not find an order with those details.");
    await fresh.getByLabel("Email or phone used at checkout").fill("asha.buyer@example.test");
    await fresh.getByRole("button", { name: "Find order" }).click();
    await expect(fresh.getByTestId("order-number")).toHaveText(`#${number}`);
    await expect(fresh.getByTestId("delivery-hidden")).toBeVisible();
    await expect(fresh.getByTestId("order-page")).not.toContainText("411001");
    await fresh.close();
  });

  test("merchant sees the order, moves it forward, and the state machine is respected", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/orders`);
    await expect(page.getByTestId("orders-count")).toContainText("1 order"); // the double click made one order
    // Desktop shows the table, mobile shows cards; the order number link works in both.
    await page.getByRole("link", { name: /#1001/ }).first().click();
    await expect(page.getByTestId("order-title")).toContainText("Order #1001");
    await expect(page.getByTestId("order-total")).toHaveText("₹3,596.64");
    await expect(page.getByText("asha.buyer@example.test")).toBeVisible();
    await expect(page.getByTestId("order-timeline")).toContainText("Order placed");
    await expect(page.getByText("Cash can be marked as collected once the order has shipped.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark cash collected" })).toHaveCount(0);
    await expect(page.getByText("Record a refund")).toHaveCount(0);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-order-detail.png`, fullPage: true });

    await page.getByRole("button", { name: "Confirm order" }).click();
    await expect(page.getByText("Order marked as confirmed.")).toBeVisible();
    await page.getByRole("button", { name: "Mark as packed" }).click();
    await expect(page.getByText("Order marked as packed.")).toBeVisible();
    await page.getByRole("button", { name: "Mark as shipped" }).click();
    await expect(page.getByText("Order marked as shipped.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel this order" })).toHaveCount(0); // too late to cancel once shipped
    await page.getByRole("button", { name: "Mark cash collected" }).click();
    await expect(page.getByText("Cash recorded as collected.")).toBeVisible();
    // Refunds sit behind a confirm step: the button only appears after the section is opened.
    await expect(page.getByText("Record a refund")).toBeVisible();
    await expect(page.getByRole("button", { name: "I have refunded the customer: record it" })).toBeHidden();
    await page.getByText("Record a refund").click();
    await expect(page.getByRole("button", { name: "I have refunded the customer: record it" })).toBeVisible();
    await expect(page.getByTestId("order-timeline")).toContainText("Payment: pay_on_delivery → paid");

    // Filters and the list reflect the new state.
    await page.goto(`${storeUrl}/orders?status=shipped`);
    await expect(page.getByTestId("orders-count")).toContainText("1 order");
    await page.goto(`${storeUrl}/orders?status=placed`);
    await expect(page.getByText("No orders match")).toBeVisible();
    await page.goto(`${storeUrl}/orders?q=asha.buyer`);
    await expect(page.getByTestId("orders-count")).toContainText("1 order");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-orders-list.png`, fullPage: true });

    // The shopper's page now shows the recorded cash payment, from persisted state.
    await page.goto(orderPath); // the private link
    await expect(page.getByTestId("order-headline-title")).toHaveText("Cash received");
    await expect(page.getByTestId("order-status")).toHaveText("Shipped");
  });

  test("shopper reaches the same checkout in host mode with links that stay on the store host", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "host mode is routing, not layout: one project is enough");
    const PORT = Number(process.env.E2E_PORT ?? 3100);
    const host = `http://${slug}.localhost:${PORT}`;
    await page.goto(`${host}/products/cotton-kurta`);
    await page.getByTestId("add-to-cart").click();
    await page.getByTestId("view-cart-link").click();
    await expect(page).toHaveURL(`${host}/cart`);
    await expect(page.getByTestId("quote-total")).toHaveText("₹3,007.82"); // 2,499 + 50 shipping, 18% tax on 2,549 = 458.82
    await page.getByTestId("go-checkout").click();
    await expect(page).toHaveURL(`${host}/checkout`);
    await page.getByRole("link", { name: "Edit cart" }).click();
    await expect(page).toHaveURL(`${host}/cart`);
    await page.getByTestId("remove-line").click();
    await expect(page.getByTestId("cart-empty")).toBeVisible();
  });

  test("quick add: the card button adds without leaving the listing, becomes a stepper and feeds the cart bar", async () => {
    await page.goto(`/s/${slug}/shop`);
    const card = page.getByTestId("product-card").filter({ hasText: "Cotton Kurta" });
    await card.getByTestId("quick-add").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/shop$`));
    const stepper = card.getByTestId("quick-stepper");
    await expect(stepper).toContainText("1");
    await expect(page.getByTestId("cart-bar")).toContainText("₹2,499.00");
    await stepper.getByRole("button", { name: "One more Cotton Kurta" }).click();
    await expect(page.getByTestId("cart-bar")).toHaveAccessibleName("View cart, 2 items");
    await expect(page.getByTestId("cart-bar")).toContainText("₹4,998.00"); // the server's subtotal, not browser arithmetic
    await stepper.getByRole("button", { name: "One less Cotton Kurta" }).click();
    await stepper.getByRole("button", { name: "Remove Cotton Kurta" }).click();
    await expect(card.getByTestId("quick-add")).toBeVisible();
    await expect(page.getByTestId("cart-bar")).toHaveCount(0);
  });

  test("a double tap on Add leaves one item in the cart", async () => {
    await page.goto(`/s/${slug}/shop`);
    const card = page.getByTestId("product-card").filter({ hasText: "Cotton Kurta" });
    await card.getByTestId("quick-add").dblclick();
    await expect(card.getByTestId("quick-stepper")).toContainText("1");
    await expect(page.getByTestId("cart-bar")).toHaveAccessibleName("View cart, 1 item");
  });

  test("a refused or unsent order says so where the shopper is looking, and keeps what was typed", async ({}, testInfo) => {
    await page.goto(`/s/${slug}/checkout`);
    await page.getByLabel("Email").fill("asha@example.test");
    await page.getByLabel("State").selectOption("TN");
    await page.getByLabel("Postal code").fill("625001");
    await expect(page.getByTestId("place-order")).toBeEnabled();
    await page.getByTestId("place-order").click();
    // The first wrong field is focused and in view with its own error; on a phone the button bar repeats it.
    if (testInfo.project.name === "mobile") await expect(page.getByTestId("checkout-message")).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#name-error")).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Full name")).toBeFocused();
    await expect(page.getByLabel("Full name")).toBeInViewport({ ratio: 1 });

    await context.setOffline(true);
    await page.getByTestId("place-order").click();
    await expect(page.getByTestId("checkout-message")).toContainText("could not reach the store");
    await expect(page.getByTestId("checkout-message")).toBeInViewport({ ratio: 1 });
    await context.setOffline(false);
    await expect(page.getByLabel("Email")).toHaveValue("asha@example.test");
  });
});
