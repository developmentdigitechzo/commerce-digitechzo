import { expect, test, type Page } from "@playwright/test";

/** Founder report: "buttons on the home page do nothing". Every public link must answer at once and open the right page. */

const slow = (page: Page, ms: number) =>
  page.route((u) => !u.pathname.startsWith("/_next/static"), async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => undefined);
  });

async function signUpFrom(page: Page, name: string) {
  await page.getByLabel("Your name").fill("Nav Tester");
  await page.getByLabel("Work email").fill(`nav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`);
  await page.getByLabel("Business or organization name").fill(name);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
}

test("a click on a slow server shows the progress bar at once, and it goes away on arrival", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await slow(page, 1500);
  await page.locator("main").getByRole("link", { name: "Connect store" }).click();
  await expect(page.getByTestId("nav-progress")).toBeVisible({ timeout: 700 });
  await expect(page).toHaveURL(/\/signup\?path=connect$/);
  await expect(page.getByTestId("nav-progress")).toHaveCount(0);
});

test("Create and Connect keep the chosen journey through sign-up, and for someone already signed in", async ({ page }) => {
  await page.goto("/");
  await page.locator("main").getByRole("link", { name: "Connect store" }).click();
  await expect(page.getByText("Next, you connect your existing store.")).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?path=connect");
  await signUpFrom(page, "Nav Shop");
  await expect(page).toHaveURL(/\/app\/onboarding\/connect$/);
  await page.goto("/");
  await page.locator("main").getByRole("link", { name: "Create store" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding\/create$/);
  await expect(page.getByLabel("Store name")).toBeVisible();
});

test("an unknown journey is ignored", async ({ page }) => {
  await page.goto("/signup?path=https://evil.example");
  await expect(page.locator("main").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  await signUpFrom(page, "Plain Shop");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
});

test("home cards that move on hover open a page wherever they are clicked", async ({ page }) => {
  for (const [title, url] of [["Online orders and counter bills", /\/operations$/], ["Footwear", /\/industries$/], ["Apparel and fashion", /\/industries\/apparel$/]] as const) {
    for (const corner of ["top", "bottom"] as const) {
      await page.goto("/");
      const card = page.locator("main li", { has: page.getByRole("link", { name: title, exact: true }) });
      await card.scrollIntoViewIfNeeded();
      const box = (await card.boundingBox())!;
      await card.click({ position: corner === "top" ? { x: 30, y: 30 } : { x: box.width - 40, y: box.height - 40 } });
      await expect(page).toHaveURL(url);
    }
  }
});

test("the phone menu closes when the open page is tapped again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/features");
  await page.getByTestId("mobile-menu").locator("summary").click();
  const nav = page.getByRole("navigation", { name: "Mobile" });
  await nav.getByRole("link", { name: "Features" }).click();
  await expect(nav).toBeHidden();
});
