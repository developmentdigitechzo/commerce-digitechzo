import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Business or organization name").fill("Aurora Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
}

async function openNavIfMobile(page: Page) {
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) {
    await menu.click();
    // Regression: the drawer must cover the full viewport height, not be clipped to the header.
    const dialog = page.getByRole("dialog", { name: "Navigation" });
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport && box.height >= viewport.height - 1).toBeTruthy();
  }
}

test("homepage presents both journeys equally", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Commerce, Connected." })).toBeVisible();
  // The site footer also links both journeys; the primary choice lives in <main>.
  const main = page.locator("main");
  await expect(main.getByRole("link", { name: /Create a New Store/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /Connect Existing Store/ })).toBeVisible();
});

test("sign-up validation keeps input and explains the problem", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya");
  await page.getByLabel("Work email").fill(`v-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Aurora");
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters.")).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Priya");
});

test("merchant creates a native store and connects an existing store end to end", async ({ page, request, browser }) => {
  const email = `m-${uid()}@example.test`;
  await signUp(page, email);

  // Both choices are equally visible.
  await expect(page.getByTestId("choose-create")).toBeVisible();
  await expect(page.getByTestId("choose-connect")).toBeVisible();

  // --- Path A: Create a New Store
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Aurora Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  const nativeUrl = page.url();
  await expect(page.getByTestId("store-status")).toHaveText("Draft");
  await expect(page.getByTestId("checklist-profile")).toContainText("Complete");
  await expect(page.getByTestId("publish-blockers")).toContainText("Add products");
  await expect(page.getByRole("button", { name: "Publish store" })).toBeDisabled();

  // --- Path B: Connect Existing Store (custom website)
  await page.goto("/app/onboarding");
  await page.getByTestId("choose-connect").click();
  await expect(page.getByText("Not available yet").first()).toBeVisible();
  await page.getByLabel("Store name").fill("Aurora Online");
  await page.getByLabel("Website address").fill("https://aurora.example.com");
  await page.getByRole("button", { name: "Create connection" }).click();
  const secret = (await page.getByTestId("secret").textContent())!.trim();
  expect(secret).toMatch(/^dtz_sk_/);
  await page.getByTestId("go-to-store").click();
  await expect(page.getByTestId("integration-status")).toHaveText("Waiting for first event");
  await expect(page.getByTestId("store-status")).toHaveText("Pending connection");

  // The merchant's server sends a real event through the public API.
  const body = {
    event_id: `order-${uid()}`,
    event_name: "order_created",
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    subject: { order_id: "1001" },
    data: { total: 1799, currency: "INR" },
  };
  const first = await request.post("/api/v1/events", { headers: { Authorization: `Bearer ${secret}` }, data: body });
  expect(first.status()).toBe(202);
  const dup = await request.post("/api/v1/events", { headers: { Authorization: `Bearer ${secret}` }, data: body });
  expect(dup.status()).toBe(200);
  expect((await dup.json()).status).toBe("duplicate");

  // The page follows authoritative status without a manual refresh.
  await expect(page.getByTestId("integration-status")).toHaveText("Connected", { timeout: 20_000 });
  await expect(page.getByTestId("store-status")).toHaveText("Active");
  await expect(page.getByTestId("events-table")).toContainText("order_created");
  await expect(page.getByTestId("events-table").locator("tbody tr")).toHaveCount(1);

  // Navigation works (drawer on mobile).
  await openNavIfMobile(page);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Stores" }).click();
  await expect(page.getByRole("heading", { name: "Stores" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Aurora Goods" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Aurora Online" })).toBeVisible();

  // --- Tenant isolation through the real UI/API
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signUp(otherPage, `o-${uid()}@example.test`);
  const resp = await otherPage.goto(nativeUrl);
  expect(resp?.status()).toBe(404);
  const storeId = nativeUrl.split("/").pop();
  const statusResp = await otherPage.request.get(`/api/app/stores/${storeId}/status`);
  expect(statusResp.status()).toBe(404);
  await other.close();
});

test("event API rejects unauthenticated and malformed requests", async ({ request }) => {
  const noKey = await request.post("/api/v1/events", { data: {} });
  expect(noKey.status()).toBe(401);
  const wrongType = await request.post("/api/v1/events", {
    headers: { Authorization: "Bearer dtz_sk_x", "Content-Type": "text/plain" },
    data: "hello",
  });
  expect(wrongType.status()).toBe(415);
});

test("unauthenticated users are sent to sign-in", async ({ page }) => {
  await page.goto("/app/stores");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fstores$/);
});
