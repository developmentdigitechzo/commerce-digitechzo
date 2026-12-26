import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/** Journeys for the second bug hunt: editing variants and categories, and buying with store pickup. */
test.describe.serial("second bug hunt regressions", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let productUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("Kavya Rao");
    await page.getByLabel("Work email").fill(`hunt2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`);
    await page.getByLabel("Business or organization name").fill("Teal Retail");
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.getByTestId("choose-create").click();
    await page.getByLabel("Store name").fill("Teal Goods");
    await page.getByLabel("Country / region").selectOption("IN");
    await page.getByRole("button", { name: "Create draft store" }).click();
    await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
    storeUrl = page.url();
    await page.goto(`${storeUrl}/products/new`);
    await page.getByLabel("Product name").fill("Cotton Kurta");
    await page.getByLabel(/Base price/).fill("500.00");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\?created=1$/);
    productUrl = page.url().split("?")[0]!;
    const add = page.getByTestId("add-variant-form");
    await add.getByLabel("SKU").fill("CK-M");
    await add.getByLabel("Variant title").fill("Medium");
    await add.getByLabel("Options").fill("Size: M");
    await add.getByLabel("Opening stock").fill("9");
    await add.getByRole("button", { name: "Add variant" }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(1);
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("text left in a chip box is saved with the brand page, on the first click", async () => {
    await page.goto(`${storeUrl}/brand`);
    const box = page.locator('[data-testid^="chips-"]').first();
    await box.scrollIntoViewIfNeeded();
    await box.getByRole("textbox").fill("Hand finished");
    const save = page.getByRole("button", { name: /Save brand profile/ }).first();
    await save.click();
    await expect(box.getByText("Hand finished")).toBeVisible();
    await expect(page.getByText(/unsaved changes/i)).toHaveCount(0);
    await page.reload();
    await expect(page.locator('[data-testid^="chips-"]').first().getByText("Hand finished")).toBeVisible();
  });

  const row = () => page.getByTestId("variant-row").first();
  const openEdit = async () => {
    const summary = row().locator("summary", { hasText: "Edit variant" });
    if (!(await row().getByTestId("edit-variant-form").isVisible())) await summary.click();
  };

  test("a variant can be corrected, a zero price is refused, and an archived one comes back", async () => {
    await page.goto(productUrl);
    await openEdit();
    const form = row().getByTestId("edit-variant-form");
    await form.getByLabel("Variant title").fill("Medium fit");
    await form.getByLabel(/Price override/).fill("0");
    await form.getByRole("button", { name: "Save variant" }).click();
    await expect(form.getByText(/Enter a price above 0/)).toBeVisible();
    await expect(form.getByLabel("Variant title")).toHaveValue("Medium fit");
    await form.getByLabel(/Price override/).fill("99999999999");
    await form.getByRole("button", { name: "Save variant" }).click();
    await expect(form.getByText(/This price is too high/)).toBeVisible();
    await form.getByLabel(/Price override/).fill("650");
    await form.getByRole("button", { name: "Save variant" }).click();
    await expect(row()).toContainText("Medium fit");
    await expect(row()).toContainText("650.00");
    await openEdit();
    await row().getByRole("button", { name: /Archive/ }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(0);
    await page.locator("summary", { hasText: "Archived variants (1)" }).click();
    await page.getByTestId("archived-variants").getByRole("button", { name: "Restore" }).click();
    await expect(page.getByTestId("variant-row")).toHaveCount(1);
  });

  test("a category can be renamed and removed", async () => {
    await page.goto(`${storeUrl}/products`);
    await page.getByLabel("New category").fill("Festive");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    // New stores start with a few categories, so work inside the one just added.
    const item = page.getByTestId("category-editors").getByRole("listitem").filter({ hasText: "Festive" });
    await item.locator("summary").click();
    await item.getByLabel("Name").fill("Festive wear");
    await item.getByRole("button", { name: "Save category" }).click();
    await expect(item.locator("summary")).toContainText("Festive wear");
    await item.getByRole("button", { name: "Remove category" }).click();
    await expect(item).toHaveCount(0);
  });

  test("a shopper who collects the order is never asked for an address", async () => {
    await page.goto(`${storeUrl}/shipping`);
    await page.getByTestId("zone-form").getByLabel("Zone name").fill("India");
    await page.getByTestId("zone-form").locator("details", { has: page.getByLabel("Postal code beginnings") }).locator("summary").first().click();
    await page.getByTestId("zone-form").getByLabel("Postal code beginnings").fill("600");
    await page.getByTestId("zone-form").getByRole("button", { name: "Add zone" }).click();
    const rate = page.getByTestId("rate-form");
    await rate.getByLabel("Name shoppers see").fill("Standard delivery");
    await rate.getByLabel(/^Price/).fill("50");
    await rate.getByRole("button", { name: "Add rate" }).click();
    await expect(page.getByTestId("rate-row")).toHaveCount(1);
    const pickup = page.getByTestId("pickup-form");
    await pickup.getByRole("checkbox", { name: /collect from the store/ }).check();
    await pickup.getByLabel(/Pickup instructions/).fill("Counter 2, 10 am to 6 pm.\nBring your order number.");
    await pickup.getByRole("button", { name: "Save pickup" }).click();
    await expect(page.getByText("Store pickup saved.")).toBeVisible();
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
      await sec.getByLabel("Page text").fill(`# ${title}\nSynthetic test wording.`);
      await sec.getByLabel("Published").check();
      await sec.getByRole("button", { name: "Save page" }).click();
      await expect(sec.getByText("Saved and published.")).toBeVisible();
    }
    await page.goto(storeUrl);
    await page.getByRole("button", { name: "Publish store" }).click();
    await expect(page.getByTestId("store-status")).toHaveText("Active");

    await page.goto(`/s/${slug}/products/cotton-kurta`);
    await page.getByTestId("add-to-cart").click();
    await expect(page.getByTestId("cart-count")).toHaveText("1");
    await page.goto(`/s/${slug}/checkout`);
    await page.getByLabel("Full name").fill("Asha Buyer");
    await page.getByLabel("Email").fill("asha.pickup@example.test");
    // A typed address is never quietly swapped for a pickup, whether it is outside the zone or still being priced.
    await page.getByLabel("Address line 1").fill("12 Test Street");
    await page.getByLabel("City").fill("Chennai");
    await page.getByLabel("State").selectOption("TN");
    await page.getByLabel("Postal code").fill("560001");
    await expect(page.getByTestId("undeliverable-note")).toBeVisible();
    await expect(page.getByTestId("place-order")).toBeDisabled();
    await page.getByLabel("Postal code").fill("600001");
    await page.getByLabel("Postal code").press("Enter");
    await expect(page.getByRole("radio", { name: /Standard delivery/ })).toBeChecked();
    await expect(page).toHaveURL(/\/checkout$/);
    await page.getByRole("radio", { name: /Store pickup/ }).check();
    await expect(page.getByTestId("pickup-note")).toBeVisible();
    await expect(page.getByLabel("Address line 1")).toBeHidden();
    await page.getByRole("button", { name: "Have it delivered instead" }).click();
    await expect(page.getByLabel("Address line 1")).toHaveValue("12 Test Street"); // nothing typed is lost
    await page.getByRole("radio", { name: /Store pickup/ }).check();
    await page.getByTestId("place-order").click();
    await expect(page).toHaveURL(new RegExp(`/s/${slug}/order/[A-Za-z0-9_-]{32}$`));
    await expect(page.getByTestId("order-pickup")).toContainText("You collect this order from Teal Goods");
    await expect(page.getByTestId("order-total")).toHaveText("₹650.00");
    await expect(page.getByTestId("order-journey")).toContainText("Ready to collect");
    // The merchant sees a pickup, with no carrier or tracking questions.
    await page.goto(`${storeUrl}/orders`);
    const href = await page.locator('a[href*="/orders/"]:visible').filter({ hasText: "#" }).first().getAttribute("href");
    await page.goto(href!);
    await page.getByRole("button", { name: "Confirm order" }).click();
    await page.getByRole("button", { name: "Mark as packed" }).click();
    await expect(page.getByText("The customer collects this order from the store.")).toBeVisible();
    await expect(page.getByText(/ready to collect/i).first()).toBeVisible();
    await expect(page.getByLabel("Carrier (optional)")).toHaveCount(0);
    await page.getByRole("button", { name: "Mark as ready to collect" }).click();
    await expect(page.getByText(/Order marked as ready to collect\. Invoice number/)).toBeVisible();
  });
});
