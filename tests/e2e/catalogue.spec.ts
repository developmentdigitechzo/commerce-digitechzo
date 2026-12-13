import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUpAndCreateStore(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(`cat-${uid()}@example.test`);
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

test("merchant builds a catalogue: product, variant, stock, search/filter, checklist flips", async ({ page }, testInfo) => {
  await signUpAndCreateStore(page);
  const storeUrl = page.url();
  await expect(page.getByTestId("checklist-catalog")).toContainText("Not started");

  // Truthful empty state.
  await page.getByRole("link", { name: "Manage products" }).click();
  await expect(page.getByRole("heading", { name: "No products yet" })).toBeVisible();
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-products-empty.png` });

  // Create a draft product: validation first (price), then success.
  await page.getByRole("link", { name: "Add first product" }).click();
  await page.getByLabel("Product name").fill("Handloom Scarf");
  await page.getByLabel(/Base price/).fill("12.345");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page.getByText("Enter an amount in INR")).toBeVisible();
  await expect(page.getByLabel("Product name")).toHaveValue("Handloom Scarf");
  await page.getByLabel(/Base price/).fill("499.50");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}\?created=1$/);
  await expect(page.getByTestId("product-status")).toHaveText("Draft");
  await expect(page.getByTestId("no-variants")).toBeVisible();

  // Draft product does not complete the checklist.
  await page.goto(storeUrl);
  await expect(page.getByTestId("checklist-catalog")).toContainText("Not started");
  await page.getByRole("link", { name: "Manage products" }).click();
  await page.locator('[data-testid="products-table"]:visible a, [data-testid="products-cards"]:visible a').first().click();
  await expect(page.getByTestId("no-variants")).toBeVisible();

  // Add a variant with opening stock.
  const add = page.getByTestId("add-variant-form");
  await add.getByLabel("SKU").fill("scarf-red-m");
  await add.getByLabel("Variant title").fill("Red / M");
  await add.getByLabel("Options").fill("Color: Red, Size: M");
  await add.getByLabel("Opening stock").fill("12");
  await add.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByTestId("variant-row")).toHaveCount(1);
  await expect(page.getByTestId("variant-on-hand")).toContainText("12");
  await expect(page.getByTestId("variant-row")).toContainText("SCARF-RED-M");

  // Duplicate SKU is refused with a clear message.
  await add.getByLabel("SKU").fill("SCARF-RED-M");
  await add.getByLabel("Variant title").fill("Dupe");
  await add.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByText("This SKU is already used in this store.")).toBeVisible();

  // Adjust stock: removing more than on hand is refused, a valid removal updates on-hand.
  const row = page.getByTestId("variant-row").first();
  await row.getByText("Adjust stock").click();
  const adjust = row.getByRole("form", { name: /Adjust stock for/ });
  await adjust.getByLabel("Change").selectOption("remove");
  await adjust.getByLabel("Quantity").fill("20");
  await adjust.getByRole("button", { name: "Update stock" }).click();
  await expect(page.getByText("Not enough stock: 12 on hand, cannot remove 20.")).toBeVisible();
  await expect(page.getByTestId("variant-on-hand")).toContainText("12");
  await adjust.getByLabel("Quantity").fill("4");
  await adjust.getByLabel("Reason").selectOption("damaged");
  await adjust.getByRole("button", { name: "Update stock" }).click();
  await expect(page.getByText("Stock updated. 8 on hand.")).toBeVisible();
  await expect(page.getByTestId("variant-on-hand")).toContainText("8");

  // Activate the product -> checklist flips; payments etc. stay not started until the merchant sets them up.
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Product saved.")).toBeVisible();
  await expect(page.getByTestId("product-status")).toHaveText("Active");
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-product-detail.png`, fullPage: true });
  await page.goto(storeUrl);
  await expect(page.getByTestId("checklist-catalog")).toContainText("Complete");
  await expect(page.getByTestId("checklist-payments")).toContainText("Not started");
  await expect(page.getByTestId("checklist-payments_online")).toContainText("Planned");
  await expect(page.getByTestId("publish-blockers")).not.toContainText("Add products");

  // Second product so search/filter are exercised for real.
  await page.goto(`${storeUrl}/products/new`);
  await page.getByLabel("Product name").fill("Silk Tie");
  await page.getByLabel(/Base price/).fill("1,299");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\?created=1$/);

  await page.goto(`${storeUrl}/products`);
  await page.screenshot({ path: `screenshots/${testInfo.project.name}-products-list.png`, fullPage: true });
  const names = page.locator('[data-testid="products-table"]:visible, [data-testid="products-cards"]:visible');
  await expect(names).toContainText("Handloom Scarf");
  await expect(names).toContainText("Silk Tie");

  await page.getByLabel("Search products").fill("scarf-red");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(names).toContainText("Handloom Scarf");
  await expect(names).not.toContainText("Silk Tie");

  await page.getByLabel("Search products").fill("");
  await page.getByLabel("Status filter").selectOption("draft");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(names).toContainText("Silk Tie");
  await expect(names).not.toContainText("Handloom Scarf");

  await page.getByLabel("Search products").fill("zzz-nothing");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("heading", { name: "No products match these filters" })).toBeVisible();

  // Archive: hidden by default, visible under the archived filter.
  await page.goto(`${storeUrl}/products?q=silk`);
  await page.locator('[data-testid="products-table"]:visible a, [data-testid="products-cards"]:visible a').first().click();
  await page.getByRole("button", { name: "Archive product" }).click();
  await expect(page.getByText("Product archived.")).toBeVisible();
  await page.goto(`${storeUrl}/products`);
  await expect(names).not.toContainText("Silk Tie");
  await page.goto(`${storeUrl}/products?status=archived`);
  await expect(names).toContainText("Silk Tie");
});
