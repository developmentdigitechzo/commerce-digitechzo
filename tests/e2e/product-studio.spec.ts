import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`studio-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
}

/** A synthetic "phone photo": a coloured garment-like block on a plain wall, generated here (no real photo). */
const testPhoto = () =>
  sharp({ create: { width: 1500, height: 1100, channels: 3, background: { r: 228, g: 222, b: 210 } } })
    .composite([
      { input: { create: { width: 520, height: 640, channels: 3, background: { r: 28, g: 84, b: 150 } } }, left: 490, top: 230 },
      { input: { create: { width: 200, height: 60, channels: 3, background: { r: 240, g: 200, b: 60 } } }, left: 650, top: 300 },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();

test("merchant adds a product from one photo: enhance, pick two, template draft, save, storefront shows the images", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const shot = (name: string) => page.screenshot({ path: `screenshots/${testInfo.project.name}-studio-${name}.png`, fullPage: true });
  await signUpAndCreateStore(page);
  const storeUrl = page.url();

  await page.goto(`${storeUrl}/products`);
  await page.getByTestId("open-studio").click();
  await expect(page).toHaveURL(/\/products\/studio\?draft=[0-9a-f-]{36}$/);
  const draftUrl = page.url();
  await expect(page.getByTestId("studio-step-title")).toHaveText("Photo");
  await expect(page.getByTestId("studio-camera-input")).toHaveAttribute("capture", "environment");
  await expect(page.getByTestId("studio-next")).toBeDisabled();
  await expect(page.getByRole("link", { name: "Edit all fields" })).toHaveAttribute("href", /\/products\/new$/);
  await shot("1-photo");

  // A file that is not an image is refused with a plain message; nothing moves forward.
  await page.getByTestId("studio-file-input").setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
  await expect(page.getByTestId("studio-flow").getByRole("alert")).toContainText(/JPEG, PNG or WebP/i);
  await expect(page.getByTestId("studio-step-title")).toHaveText("Photo");

  await page.getByTestId("studio-file-input").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: await testPhoto() });
  await expect(page.getByTestId("studio-step-title")).toHaveText("Pick images", { timeout: 30_000 });

  // The original plus five real enhancements, labelled truthfully. No AI without a key.
  const candidates = page.getByTestId("studio-candidate");
  await expect(candidates).toHaveCount(6, { timeout: 60_000 });
  await expect(page.getByTestId("studio-job-status")).toContainText("Completed");
  await expect(page.getByTestId("studio-job-status")).toContainText("5 of 5");
  await expect(page.locator('[data-testid="studio-candidate"][data-kind="original"]')).toContainText("Original photo");
  const enhanced = page.locator('[data-testid="studio-candidate"][data-kind="enhanced"]');
  await expect(enhanced).toHaveCount(5);
  await expect(enhanced.first()).toContainText("Enhanced");
  await expect(page.getByTestId("studio-candidates")).not.toContainText("AI generated");
  await expect(page.getByTestId("studio-ai-needs-key")).toContainText("Needs AI key");
  await expect(page.getByTestId("studio-next")).toBeDisabled();
  // Images really load, with their size known up front (no layout jump).
  const first = enhanced.first().locator("img");
  await expect(first).toHaveAttribute("width", /\d+/);
  await expect.poll(() => first.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  await enhanced.nth(1).click();
  await enhanced.nth(3).click();
  await expect(page.getByTestId("studio-selected-count")).toHaveText("2 selected");
  await expect(page.getByTestId("studio-save-state")).toHaveText("Draft saved");
  await shot("2-pick");

  // Progress survives a refresh: same step, same results, same choices.
  await page.goto(draftUrl);
  await expect(page.getByTestId("studio-step-title")).toHaveText("Pick images");
  await expect(page.getByTestId("studio-candidate")).toHaveCount(6);
  await expect(page.getByTestId("studio-selected-count")).toHaveText("2 selected");
  await page.getByTestId("studio-next").click();

  // Details: a template draft built only from what was typed.
  await expect(page.getByTestId("studio-step-title")).toHaveText("Details");
  await expect(page.getByTestId("studio-copy-needs-key")).toBeVisible();
  await page.getByLabel("Product name").fill("Blue block-print kurta");
  await page.getByLabel("What is it?").fill("Kurta");
  await page.getByLabel("Other facts (one per line)").fill("Side pockets");
  await page.getByTestId("studio-draft-template").click();
  await expect(page.getByTestId("studio-draft-label")).toHaveText("Template draft");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(/Blue block-print kurta/);
  await expect(page.getByLabel("Description", { exact: true })).toHaveValue(/Side pockets/);
  await expect(page.getByLabel("Search title")).not.toHaveValue("");
  await expect(page.getByLabel("Image description")).not.toHaveValue("");
  await shot("3-details");
  await page.getByTestId("studio-next").click();

  await expect(page.getByTestId("studio-step-title")).toHaveText("Price and stock");
  await expect(page.getByTestId("studio-next")).toBeDisabled();
  await page.getByLabel(/^Price/).fill("499.00");
  await page.getByLabel("Stock on hand").fill("7");
  await page.getByLabel("After saving").selectOption("active");
  await shot("4-price");
  await page.getByTestId("studio-next").click();

  await expect(page.getByTestId("studio-step-title")).toHaveText("Review");
  await expect(page.getByTestId("studio-review")).toContainText("Blue block-print kurta");
  await expect(page.getByTestId("studio-review").locator("img")).toHaveCount(2);
  await shot("5-review");
  await page.getByTestId("studio-save").click();

  // The product exists with exactly the two chosen images.
  await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}\?created=1$/, { timeout: 30_000 });
  await expect(page.getByTestId("product-status")).toHaveText("Active");
  await expect(page.getByTestId("product-photo")).toHaveCount(2);
  await expect(page.getByTestId("main-photo")).toHaveCount(1);
  await expect(page.getByTestId("product-photos")).toContainText("Enhanced");
  await expect(page.getByTestId("alt-warning")).toHaveCount(0);
  await expect(page.getByTestId("variant-on-hand")).toContainText("7");
  await shot("6-product");

  // The finished draft cannot be reused, and the list no longer offers it.
  await page.goto(draftUrl);
  await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}$/);
  await page.goto(`${storeUrl}/products`);
  await expect(page.getByTestId("studio-drafts")).toHaveCount(0);

  // Storefront (merchant preview): the listing and the product page show the real photos.
  await page.goto(`${storeUrl}/preview/shop`);
  const cardImg = page.getByTestId("product-card").first().getByTestId("product-image");
  await expect(cardImg).toHaveAttribute("alt", /kurta/i);
  await expect(cardImg).toHaveAttribute("width", /\d+/);
  await expect(cardImg).toHaveAttribute("height", /\d+/);
  await expect.poll(() => cardImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await shot("7-shop");
  await page.getByTestId("product-card").first().getByRole("link").click();
  await expect(page.getByTestId("product-title")).toHaveText("Blue block-print kurta");
  await expect(page.getByTestId("product-gallery").getByTestId("product-image")).toHaveCount(2);
  await expect(page.getByTestId("product-features")).toContainText("Side pockets");
  await expect(page.getByTestId("try-on-open")).toHaveCount(0); // no AI key: shoppers never see try-on
  const hero = page.getByTestId("product-gallery").getByTestId("product-image").first();
  await expect.poll(() => hero.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await shot("8-storefront-product");

  // Image responses are hardened; a signed-out visitor cannot fetch photos of an unpublished store.
  const src = await hero.getAttribute("src");
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/webp");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["cache-control"]).toContain("private");
  const anon = await (await page.context().browser()!.newContext()).request.get(new URL(src!, page.url()).toString());
  expect(anon.status()).toBe(404);

  // AI features page: truthful states.
  await page.goto(`${storeUrl}/ai-features`);
  await expect(page.getByTestId("ai-feature-product_studio")).toContainText("Available");
  await expect(page.getByTestId("ai-features-other")).toContainText("Planned");
  await expect(page.getByTestId("ai-features-other")).toContainText("Guided product finder");
  await shot("9-ai-features");
});
