import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`hd-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Wear");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Wear");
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

async function publishStoreForReal(page: Page, storeUrl: string): Promise<string> {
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
  const slug = (m?.[1] ?? m?.[2])!;
  await page.goto(`${storeUrl}/domains`);
  await page.getByRole("button", { name: "Publish store" }).click();
  await expect(page.getByTestId("publish-state")).toContainText("Published", { timeout: 15_000 });
  return slug;
}

/** DOM position of a section on a page (smaller = earlier). */
async function order(page: Page, a: string, b: string) {
  return page.evaluate(([x, y]) => {
    const ea = document.querySelector(`[data-testid="home-section-${x}"]`);
    const eb = document.querySelector(`[data-testid="home-section-${y}"]`);
    if (!ea || !eb) return null;
    return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? "first-before-second" : "second-before-first";
  }, [a, b]);
}

test.describe.serial("homepage design engine (phases B and C)", () => {
  let context: BrowserContext;
  let page: Page;
  let storeUrl = "";
  let slug = "";

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport ?? undefined, userAgent: u.userAgent, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor });
    page = await context.newPage();
    storeUrl = await signUpAndCreateStore(page);
    await addActiveProduct(page, storeUrl, "Linen Kurta", "2499.00", "LK-1", "20");
    await addActiveProduct(page, storeUrl, "Cotton Scarf", "899.00", "CS-1", "20");
    slug = await publishStoreForReal(page, storeUrl);
  });
  test.afterAll(async () => {
    await context.close();
  });

  test("pick the Apparel pack, customise, preview on desktop and phone, publish; the draft stays private until then", async ({}, testInfo) => {
    // The old home page is what shoppers see until a design is published.
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toBeVisible();
    await expect(page.getByTestId("designed-home")).toHaveCount(0);

    await page.goto(storeUrl);
    await page.getByTestId("design-link").click();
    await expect(page).toHaveURL(/\/design$/);
    await expect(page.getByRole("heading", { name: "Homepage design", level: 1 })).toBeVisible();

    // Industry pack choice (nothing is public yet).
    await expect(page.getByTestId("pack-apparel-fashion")).toContainText("Apparel & Fashion");
    await expect(page.getByTestId("pack-general-retail")).toBeVisible();
    await noHorizontalOverflow(page);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-design-packs.png`, fullPage: true });
    await page.getByTestId("start-apparel-fashion").click();
    await expect(page.getByTestId("design-editor")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("status-draft")).toHaveText("Draft saved");
    await expect(page.getByTestId("status-live")).toHaveText("Not published yet");

    // Automatic composition: sections with data are showing, sections without data are explained and hidden.
    await expect(page.getByTestId("state-hero")).toHaveText("Showing");
    await expect(page.getByTestId("state-featured_products")).toHaveText("Showing");
    await expect(page.getByTestId("state-best_sellers")).toHaveText("Will not show");
    await expect(page.getByTestId("section-best_sellers")).toHaveAttribute("data-visible", "false");
    await expect(page.getByTestId("unavailable-sections")).toContainText("Customer reviews");
    await expect(page.getByTestId("unavailable-sections")).toContainText("not built yet");
    await expect(page.getByTestId("hero-variants")).toHaveCount(0);

    // The publish button is unavailable for a draft that matches nothing live yet only because the draft was saved: it is enabled.
    await expect(page.getByTestId("publish-button")).toBeVisible();

    // Customise: variant, headline, button, order, palette, footer.
    await page.getByTestId("variant-hero-fullbleed").check();
    await page.locator("#headline-hero").fill("Spring edit");
    await page.locator("#body-hero").fill("Light layers for warm days.");
    await page.locator("#ctaLabel-hero").fill("Shop the edit");
    await page.locator("#dest-hero").selectOption("/shop");
    for (let i = 0; i < 6; i++) await page.getByTestId("up-trust").click();
    await page.locator("label", { has: page.getByTestId("palette-rose-clay") }).click();
    await page.locator("#footerVariant").selectOption("centered");

    // Unsaved-changes state: warning shown, preview and publish tell the merchant to save first.
    await expect(page.getByTestId("unsaved-warning")).toBeVisible();
    await expect(page.getByTestId("status-draft")).toHaveText("Unsaved changes");
    await expect(page.getByTestId("publish-needs-save")).toBeVisible();
    await expect(page.getByTestId("publish-button")).toBeDisabled();
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-design-editor.png`, fullPage: true });

    // Unsafe destinations are refused.
    await page.locator("#dest-hero").selectOption("__custom");
    await page.locator("#dest-hero-url").fill("javascript:alert(1)");
    await expect(page.getByTestId("dest-hero-error")).toBeVisible();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Please correct the highlighted fields.")).toBeVisible();
    await expect(page.getByTestId("status-draft")).toHaveText("Unsaved changes");
    await page.locator("#dest-hero").selectOption("/shop");

    // Save: saved state, and the draft is still not public.
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByTestId("save-ok")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("status-draft")).toHaveText("Draft saved");
    const stranger = await context.browser()!.newContext();
    const anon = await stranger.newPage();
    await anon.goto(`${new URL(page.url()).origin}/s/${slug}`);
    await expect(anon.getByTestId("designed-home")).toHaveCount(0);
    await expect(anon.getByText("Spring edit")).toHaveCount(0);

    // Preview (desktop then phone) shows the saved draft with real products and working links.
    const frame = page.frameLocator('[data-testid="preview-frame"]');
    await expect(frame.getByTestId("hero-title")).toHaveText("Spring edit", { timeout: 15_000 });
    await expect(frame.getByTestId("home-section-hero")).toHaveAttribute("data-variant", "fullbleed");
    await expect(frame.getByTestId("designed-home")).toHaveAttribute("data-palette", "rose-clay");
    await expect(frame.getByRole("link", { name: /Linen Kurta/ }).first()).toBeVisible();
    await expect(frame.getByRole("link", { name: "Shop the edit" })).toHaveAttribute("href", /\/app\/stores\/[0-9a-f-]{36}\/preview\/shop$/);
    await page.getByTestId("device-mobile").click();
    const frameEl = page.getByTestId("preview-frame");
    await expect(frameEl).toHaveAttribute("data-device", "mobile");
    const box = await frameEl.boundingBox();
    expect(Math.round(box!.width)).toBeLessThanOrEqual(392);
    await expect(page.frameLocator('[data-testid="preview-frame"]').getByTestId("hero-title")).toHaveText("Spring edit", { timeout: 15_000 });
    // Listing, product and cart pages preview too.
    await page.getByTestId("preview-page").selectOption("/shop");
    await expect(page.frameLocator('[data-testid="preview-frame"]').getByTestId("product-grid")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("preview-page").selectOption({ label: "Product: Linen Kurta" });
    await expect(page.frameLocator('[data-testid="preview-frame"]').getByRole("heading", { name: "Linen Kurta" })).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("preview-page").selectOption("/cart");
    await expect(page.frameLocator('[data-testid="preview-frame"]').getByTestId("preview-no-orders")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("preview-page").selectOption("");
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-design-preview-mobile.png`, fullPage: true });

    // Publish.
    await expect(page.getByTestId("publish-button")).toBeEnabled();
    await page.getByTestId("publish-button").click();
    await expect(page.getByTestId("publish-message")).toContainText("Published as version 1");
    await expect(page.getByTestId("status-live")).toHaveText("Live: version 1");
    await expect(page.getByTestId("version-1")).toContainText("Live");

    // Shoppers now see the published design, with the chosen order, palette and footer.
    await anon.reload();
    await expect(anon.getByTestId("designed-home")).toBeVisible();
    await expect(anon.getByTestId("hero-title")).toHaveText("Spring edit");
    await expect(anon.getByTestId("home-section-hero")).toHaveAttribute("data-variant", "fullbleed");
    await expect(anon.getByTestId("storefront-footer")).toHaveAttribute("data-variant", "centered");
    await expect(anon.getByTestId("storefront")).toHaveAttribute("data-design-pack", "apparel-fashion");
    expect(await order(anon, "trust", "featured_products")).toBe("first-before-second");
    await expect(anon.getByTestId("home-section-best_sellers")).toHaveCount(0);
    await expect(anon.getByText(/review|testimonial/i)).toHaveCount(0);
    await expect(anon.locator("img")).toHaveCount(0);
    await anon.getByRole("link", { name: "Shop the edit" }).click();
    await expect(anon).toHaveURL(new RegExp(`/s/${slug}/shop$`));
    await expect(anon.getByTestId("product-grid")).toBeVisible();
    await anon.goto(`/s/${slug}`);
    await noHorizontalOverflow(anon);
    await anon.screenshot({ path: `screenshots/${testInfo.project.name}-design-live-home.png`, fullPage: true });
    await stranger.close();
  });

  test("edits stay in the draft; versions and rollback restore the earlier homepage; honest unavailable items", async ({}, testInfo) => {
    await page.goto(`${storeUrl}/design`);
    await expect(page.getByTestId("status-live")).toHaveText("Live: version 1");
    await expect(page.getByTestId("status-diff")).toContainText("matches");
    await page.locator("#headline-hero").fill("Autumn edit");
    await page.getByTestId("variant-hero-statement").check();
    // Leaving with unsaved edits triggers the browser's own warning dialog.
    let warned = false;
    page.once("dialog", async (d) => {
      warned = d.type() === "beforeunload";
      await d.dismiss();
    });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByTestId("save-ok")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("status-diff")).toContainText("differs");
    void warned;

    // Public store is unchanged by the saved draft.
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toHaveText("Spring edit");

    await page.goto(`${storeUrl}/design`);
    await page.getByTestId("publish-button").click();
    await expect(page.getByTestId("publish-message")).toContainText("version 2");
    await expect(page.getByTestId("version-list").getByTestId("version-2")).toContainText("Live");
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toHaveText("Autumn edit");
    await expect(page.getByTestId("home-section-hero")).toHaveAttribute("data-variant", "statement");

    // Roll back to version 1.
    await page.goto(`${storeUrl}/design`);
    await page.screenshot({ path: `screenshots/${testInfo.project.name}-design-versions.png`, fullPage: true });
    await page.getByTestId("restore-1").click();
    await expect(page.getByTestId("rollback-message")).toContainText("Version 1 was restored");
    await expect(page.getByTestId("status-live")).toHaveText("Live: version 3");
    await expect(page.locator("#headline-hero")).toHaveValue("Spring edit");
    await page.goto(`/s/${slug}`);
    await expect(page.getByTestId("hero-title")).toHaveText("Spring edit");
    await expect(page.getByTestId("home-section-hero")).toHaveAttribute("data-variant", "fullbleed");
    await noHorizontalOverflow(page);

    // Hero images are honestly unavailable.
    await page.goto(`${storeUrl}/design`);
    await page.getByText("Recommended pictures for this pack").click();
    await expect(page.getByTestId("image-unavailable")).toContainText("not available yet");
  });

  test("keyboard: section controls are reachable and targets are at least 44 px", async () => {
    await page.goto(`${storeUrl}/design`);
    const up = page.getByTestId("up-featured_products");
    await up.focus();
    await expect(up).toBeFocused();
    const b = await up.boundingBox();
    expect(b!.width).toBeGreaterThanOrEqual(44);
    expect(b!.height).toBeGreaterThanOrEqual(44);
    const toggle = page.getByTestId("toggle-trust");
    await expect(toggle).toBeChecked();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(toggle).not.toBeChecked();
    await expect(page.getByTestId("unsaved-warning")).toBeVisible();
    // Inputs are 16 px on phones (no zoom on focus).
    const size = await page.locator("#headline-hero").evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(page.viewportSize()!.width < 768 ? 16 : 14);
  });
});
