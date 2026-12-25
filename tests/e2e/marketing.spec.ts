import { expect, test } from "@playwright/test";

/** Marketing site: every page renders, has one h1, the shell links resolve, and both primary CTAs reach sign-up. */
const PAGES = [
  "/features",
  "/create-store",
  "/connect-store",
  "/ai",
  "/industries",
  "/industries/apparel",
  "/operations",
  "/developers",
  "/security",
  "/about",
  "/contact",
  "/roadmap",
  "/legal/privacy",
  "/legal/terms",
];

const BANNED = [/\bISO\b/, /SOC ?2/i, /99\.9/, /trusted by/i, /bank-grade/i, /#1\b/, /powered by/i];

test("every marketing page returns 200 with one h1, landmarks, metadata and both primary CTAs", async ({ page }) => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const path of PAGES) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.locator("h1"), path).toHaveCount(1);
    await expect(page.locator("main#main"), path).toHaveCount(1);
    await expect(page.locator("header"), path).toHaveCount(1);
    await expect(page.locator("footer"), path).toHaveCount(1);

    const title = await page.title();
    expect(title, path).toContain("DigiTechzo Commerce");
    titles.add(title);
    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description?.length ?? 0, path).toBeGreaterThan(40);
    descriptions.add(description ?? "");
    expect(await page.locator('link[rel="canonical"]').getAttribute("href"), path).toMatch(new RegExp(`${path}$`));
    expect(await page.locator('meta[property="og:title"]').getAttribute("content"), path).toBeTruthy();
    const robots = await page.locator('meta[name="robots"]').getAttribute("content");
    if (path.startsWith("/legal/")) {
      expect(robots, path).toContain("noindex");
      await expect(page.getByText("This document is a draft and has not yet been reviewed by legal counsel."), path).toBeVisible();
    } else {
      expect(robots ?? "", path).not.toContain("noindex");
    }

    // The page ends with the two equal journeys.
    const band = page.locator("section[aria-labelledby='cta-band-title']");
    await expect(band.getByRole("link", { name: "Create a New Store" }), path).toHaveAttribute("href", "/signup?path=create");
    await expect(band.getByRole("link", { name: "Connect Existing Store" }), path).toHaveAttribute("href", "/signup?path=connect");

    const text = await page.locator("body").innerText();
    for (const re of BANNED) expect(re.test(text), `${path} ${re}`).toBe(false);
  }
  expect(titles.size).toBe(PAGES.length);
  expect(descriptions.size).toBe(PAGES.length);
});

test("header and footer links resolve, and the CTAs reach sign-up", async ({ page }) => {
  await page.goto("/features");
  const hrefs = await page.locator("header a[href^='/'], footer a[href^='/']").evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("href")!))]);
  expect(hrefs.length).toBeGreaterThan(15);
  for (const href of hrefs) {
    const res = await page.request.get(href);
    expect(res.status(), href).toBe(200);
  }
  await page.goto("/features");
  await page.locator("section[aria-labelledby='cta-band-title']").getByRole("link", { name: "Create a New Store" }).click();
  await expect(page).toHaveURL(/\/signup\?path=create$/);
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.goto("/connect-store");
  await page.locator("section[aria-labelledby='cta-band-title']").getByRole("link", { name: "Connect Existing Store" }).click();
  await expect(page).toHaveURL(/\/signup\?path=connect$/);
});

test("contact page shows the published company details", async ({ page }) => {
  await page.goto("/contact");
  const main = page.locator("main");
  await expect(main.getByRole("link", { name: "hello@digitechzo.com" })).toHaveAttribute("href", "mailto:hello@digitechzo.com");
  await expect(main.getByRole("link", { name: "+91 93451 39619" })).toHaveAttribute("href", "tel:+919345139619");
  await expect(main.getByRole("link", { name: "+91 63795 54975" })).toHaveAttribute("href", "tel:+916379554975");
  await expect(main.getByText("Madurai, Tamil Nadu 625011")).toBeVisible();
  await expect(main.getByText("Las Vegas, NV 89113")).toBeVisible();
  await expect(main.locator("form")).toHaveCount(0);
});

test("mobile menu opens and closes by keyboard, and no page overflows at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/features");
  const menu = page.getByTestId("mobile-menu");
  const summary = menu.locator("summary");
  await expect(summary).toBeVisible();
  const box = await summary.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const mobileNav = page.getByRole("navigation", { name: "Mobile" });
  await expect(mobileNav).toBeHidden();
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(mobileNav).toBeVisible();
  await expect(mobileNav.getByRole("link", { name: "Pricing" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mobileNav).toBeHidden();
  await page.keyboard.press("Enter");
  await mobileNav.getByRole("link", { name: "Industries" }).click();
  await expect(page).toHaveURL(/\/industries$/);
  await expect(mobileNav).toBeHidden();

  for (const path of PAGES) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("skip link is the first focus stop and targets main", async ({ page }) => {
  await page.goto("/about");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveAttribute("href", "#main");
});

test("unknown platform address shows the site 404; sitemap and robots list only public pages", async ({ page }) => {
  const res = await page.goto("/no-such-marketing-page");
  expect(res?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("This page does not exist.");
  await expect(page.locator("footer")).toHaveCount(1);

  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  for (const path of PAGES.filter((p) => !p.startsWith("/legal/"))) expect(xml, path).toContain(`${path}</loc>`);
  expect(xml).not.toContain("/legal/");
  expect(xml).not.toContain("/app/");
  expect(xml).not.toContain("/app<");
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /app/");
  expect(robots).toContain("/sitemap.xml");
});

test("mobile menu works with JavaScript switched off", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto("/developers");
  const nav = page.getByRole("navigation", { name: "Mobile" });
  await expect(nav).toBeHidden();
  await page.getByTestId("mobile-menu").locator("summary").click();
  await expect(nav.getByRole("link", { name: "Features" })).toBeVisible();
  await ctx.close();
});
