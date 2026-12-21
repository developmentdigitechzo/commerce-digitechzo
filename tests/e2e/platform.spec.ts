import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { totpCode, totpCodeAtStep, totpStep } from "../../src/server/platform/totp";

// One platform admin per project is created by scripts/create-platform-admin.ts in the web server command
// (playwright.config.ts). Each enrols two-step sign-in through the real enrolment page below.
function staffLogin(project: string): { email: string; password: string } {
  const text = readFileSync(`.data/e2e-platform-admin-${project}.txt`, "utf8");
  return { email: /email:\s+(\S+)/.exec(text)![1]!, password: /password:\s+(\S+)/.exec(text)![1]! };
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

test("platform portal: merchant cookie is no key, sign in, overview, organizations, detail, sign out", async ({ page, context }, testInfo) => {
  test.setTimeout(150_000);
  // Each project signs in from its own (documentation-range) client address, so the strict per-IP staff sign-in
  // limits (8 attempts, then 1 per 30 s) count the desktop and mobile runs separately, like two real staff members.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": testInfo.project.name === "mobile" ? "198.51.100.22" : "198.51.100.11" });
  const org = `Meridian Textiles ${uid()}`;
  const mobile = testInfo.project.name === "mobile";

  await test.step("a merchant session never opens the portal (and the reverse)", async () => {
    await page.goto("/signup");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Your name").fill("Meera Iyer");
    await page.getByLabel("Work email").fill(`merchant-${uid()}@example.test`);
    await page.getByLabel("Business or organization name").fill(org);
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/app\/onboarding$/);
    await page.goto("/platform");
    await expect(page).toHaveURL(/\/platform\/login$/);
    await expect(page.getByRole("heading", { name: "Platform sign in" })).toBeVisible();
    await page.goto("/platform/tenants");
    await expect(page).toHaveURL(/\/platform\/login$/);
    // Drop the merchant cookie so the next step proves the platform cookie alone cannot open /app.
    await context.clearCookies({ name: "dtz_session" });
  });

  const { email, password } = staffLogin(testInfo.project.name);
  let secret = "";
  let enrolCode = "";
  let recoveryCodes: string[] = [];

  await test.step("wrong password shows one generic message", async () => {
    await page.goto("/platform/login");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("not-the-password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("The email or password is incorrect.")).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step("a correct password alone does not open the portal: first sign-in must set up two-step", async () => {
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/platform\/login\/enrol$/);
    await expect(page.getByRole("heading", { name: "Set up two-step sign-in" })).toBeVisible();
    // The pending step is not a session.
    await page.goto("/platform/tenants");
    await expect(page).toHaveURL(/\/platform\/login$/);
    await page.goto("/platform/login/enrol");
    secret = (await page.getByTestId("totp-secret").innerText()).replace(/\s/g, "");
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(await noOverflow(page)).toBe(true);
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    enrolCode = totpCode(secret, Date.now());
    await page.getByLabel("6-digit code").fill(enrolCode);
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await expect(page.getByTestId("recovery-codes")).toBeVisible();
    recoveryCodes = (await page.getByTestId("recovery-codes").locator("li").allInnerTexts()).map((t) => t.trim());
    expect(recoveryCodes).toHaveLength(10);
    expect(await noOverflow(page)).toBe(true);
    await page.getByRole("button", { name: "Continue to the portal" }).click();
    await expect(page.getByText("Tick the box to confirm you saved your recovery codes.")).toBeVisible();
    await page.getByLabel("I have saved my recovery codes somewhere safe").check();
    await page.getByRole("button", { name: "Continue to the portal" }).click();
    await expect(page).toHaveURL(/\/platform$/);
  });

  await test.step("see the overview with honest resource states", async () => {
    await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
    await expect(page.getByTestId("db-status")).toHaveText("OK");
    await expect(page.getByTestId("resource-cpu")).toHaveText("Not measured on this host");
    await expect(page.getByTestId("resource-disk")).toHaveText("Not measured on this host");
    await expect(page.getByTestId("platform-activity")).toContainText("platform.login.succeeded");
    expect(await noOverflow(page)).toBe(true);
    // The platform session does not open the merchant app.
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/platform");
  });

  await test.step("organizations list: search, then detail", async () => {
    await page.getByRole("link", { name: "Organizations", exact: true }).click();
    await expect(page).toHaveURL(/\/platform\/tenants$/);
    await page.getByLabel("Search by organization name").fill(org);
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/q=/);
    await expect(page.getByTestId("tenant-count")).toContainText("1 organization");
    expect(await noOverflow(page)).toBe(true);
    await page.getByRole("link", { name: org }).first().click();
    await expect(page).toHaveURL(/\/platform\/tenants\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: org })).toBeVisible();
    await expect(page.getByText("Recent activity (action names only)")).toBeVisible();
    await expect(page.getByText("tenant.created")).toBeVisible();
    // No merchant contact data on the page.
    await expect(page.getByText("merchant-")).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
    await page.goto("/platform/tenants/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
    await page.goto("/platform/tenants/not-an-id");
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  });

  await test.step("sign out ends the session for real", async () => {
    await page.goto("/platform");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/platform\/login$/);
    await page.goto("/platform");
    await expect(page).toHaveURL(/\/platform\/login$/);
    if (mobile) expect(await noOverflow(page)).toBe(true);
  });

  const passwordStep = async () => {
    await page.goto("/platform/login");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/platform\/login\/verify$/);
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  };

  await test.step("next sign-in asks for a code; a used code is refused, a fresh one works", async () => {
    await passwordStep();
    expect(await noOverflow(page)).toBe(true);
    await page.getByLabel("6-digit code").fill(enrolCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    await page.getByLabel("6-digit code").fill(totpCodeAtStep(secret, totpStep(Date.now()) + 1));
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/platform$/);
    await expect(page.getByTestId("platform-activity")).toContainText("platform.2fa.failed");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/platform\/login$/);
  });

  await test.step("a recovery code signs in once", async () => {
    await passwordStep();
    await page.getByRole("button", { name: "Lost your phone? Use a recovery code" }).click();
    await page.getByLabel("Recovery code").fill(recoveryCodes[0]!);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/platform$/);
    await page.getByRole("button", { name: "Sign out" }).click();
    await passwordStep();
    await page.getByRole("button", { name: "Lost your phone? Use a recovery code" }).click();
    await page.getByLabel("Recovery code").fill(recoveryCodes[0]!);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("That code did not work.")).toBeVisible();
    if (mobile) expect(await noOverflow(page)).toBe(true);
  });
});
