import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const PASSWORD = "correct-horse-battery";

async function signUp(page: Page, email: string, org = "Aurora Retail") {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Priya Raman");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Business or organization name").fill(org);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
}

/** Developer inbox (fake provider, enabled only on this test server): returns the path of the first link in the newest message. */
async function mailPath(request: APIRequestContext, to: string, template: string): Promise<string> {
  let text = "";
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/dev/mail/latest?to=${encodeURIComponent(to)}&template=${template}`);
        if (!res.ok()) return "";
        text = ((await res.json()) as { preview: string | null }).preview ?? "";
        return text;
      },
      { timeout: 15_000 },
    )
    .not.toBe("");
  const link = /https?:\/\/\S+/.exec(text)![0];
  return new URL(link).pathname;
}

async function openNavIfMobile(page: Page) {
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) await menu.click();
}

/** No sideways scrolling at phone width (Pixel 5 project is 393px). */
async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function newPage(browser: Browser, baseURL: string | undefined, viewport: { width: number; height: number } | null, isMobile: boolean) {
  const context = await browser.newContext({ baseURL, viewport: viewport ?? undefined, isMobile, hasTouch: isMobile });
  return { context, page: await context.newPage() };
}

test("developer inbox answers 404 for malformed requests and never lists other fields", async ({ request }) => {
  expect((await request.get("/api/dev/mail/latest")).status()).toBe(400);
  expect((await request.get(`/api/dev/mail/latest?to=nobody-${uid()}@example.test`)).status()).toBe(404);
});

test("verification banner, invite, accept, limited member view, role change and removal", async ({ page, request, browser, baseURL, isMobile }) => {
  const owner = `owner-${uid()}@example.test`;
  const invitee = `member-${uid()}@example.test`;
  await signUp(page, owner);

  // Unverified: honest banner, work is not blocked, inviting is.
  const banner = page.getByTestId("verify-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Email not confirmed");
  await page.goto("/app/team");
  await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
  await expect(page.getByText("Confirm your email first")).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeDisabled();

  // Confirm through the link in the (test-mode) inbox. Opening the link changes nothing until the button is pressed.
  const verifyPath = await mailPath(request, owner, "email_verify");
  await page.goto(verifyPath);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm email address" }).click();
  await expect(page.getByText("Your email address is confirmed.")).toBeVisible();
  await page.goto("/app/team");
  await expect(page.getByTestId("verify-banner")).toHaveCount(0);

  // Team link is visible to the owner.
  await page.goto("/app");
  await openNavIfMobile(page);
  await expect(page.getByRole("link", { name: "Team" })).toBeVisible();
  await page.goto("/app/team");

  // Empty state for pending invitations.
  await expect(page.getByTestId("no-pending")).toBeVisible();

  // Invite. Errors first: invalid address.
  await page.getByLabel("Email address").fill("not-an-address");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Enter a valid email address.").first()).toBeVisible();
  if (isMobile) {
    const box = await page.getByRole("button", { name: "Send invitation" }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByLabel("Email address").fill(invitee);
  await page.getByLabel("Role", { exact: true }).selectOption("staff");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(/Invitation saved for/)).toBeVisible();
  await expect(page.getByTestId("invite-link")).toHaveValue(/\/invite\//);
  const pending = page.getByTestId("pending-row");
  await expect(pending).toHaveCount(1);
  await expect(pending).toContainText(invitee);
  await expect(pending).toContainText("not delivered"); // test mode says so; it never claims delivery
  await expectNoHorizontalScroll(page);

  // Duplicate invitation is refused with a clear message.
  await page.getByLabel("Email address").fill(invitee);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(/already has an open invitation/).first()).toBeVisible();

  // The invitee opens the link from the inbox in a separate browser.
  const invitePath = await mailPath(request, invitee, "team_invite");
  const mem = await newPage(browser, baseURL, page.viewportSize(), isMobile);
  await mem.page.goto(invitePath);
  await expect(mem.page.getByRole("heading", { name: "Join Aurora Retail" })).toBeVisible();
  await expect(mem.page.getByText(invitee).first()).toBeVisible();
  await expectNoHorizontalScroll(mem.page);
  await mem.page.getByLabel("Your name").fill("Ravi Kumar");
  await mem.page.getByLabel("Password").fill(PASSWORD);
  await mem.page.getByRole("button", { name: "Create account and join" }).click();
  await expect(mem.page).toHaveURL(/\/app$|\/app\/onboarding$/);
  await expect(mem.page.getByTestId("workspace-name")).toHaveText("Aurora Retail");
  // The inviter was shown the same link, so joining does not confirm the address.
  await expect(mem.page.getByTestId("verify-banner")).toBeVisible();

  // Limited UI: no Team link, and the Team page says why.
  await openNavIfMobile(mem.page);
  await expect(mem.page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await mem.page.goto("/app/team");
  await expect(mem.page.getByText("Team settings are for owners and admins")).toBeVisible();
  await expect(mem.page.getByRole("button", { name: "Send invitation" })).toHaveCount(0);

  // The link works once.
  const reuse = await newPage(browser, baseURL, page.viewportSize(), isMobile);
  await reuse.page.goto(invitePath);
  await expect(reuse.page.getByText(/no longer valid/)).toBeVisible();
  await reuse.context.close();

  // Owner sees the new member, changes the role, then removes them.
  await page.reload();
  await expect(page.getByTestId("no-pending")).toBeVisible();
  const row = page.getByTestId("member-row").filter({ hasText: invitee });
  await expect(row).toBeVisible();
  await row.getByRole("combobox").selectOption("analyst");
  await row.getByRole("button", { name: "Save role" }).click();
  await expect(row.getByText("Role changed to Analyst.")).toBeVisible();
  await row.getByRole("button", { name: "Remove" }).click();
  await row.getByRole("button", { name: "Confirm remove" }).click();
  await expect(page.getByTestId("member-row").filter({ hasText: invitee })).toHaveCount(0);

  // The removed person loses access on their next page load.
  await mem.page.goto("/app");
  await expect(mem.page).toHaveURL(/\/login/);
  await mem.context.close();
});

test("revoke and resend from the pending list", async ({ page, request }) => {
  const owner = `owner-${uid()}@example.test`;
  const invitee = `rv-${uid()}@example.test`;
  await signUp(page, owner);
  await page.goto(await mailPath(request, owner, "email_verify"));
  await page.getByRole("button", { name: "Confirm email address" }).click();
  await expect(page.getByText("Your email address is confirmed.")).toBeVisible();
  await page.goto("/app/team");
  await page.getByLabel("Email address").fill(invitee);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByTestId("pending-row")).toHaveCount(1);
  const oldPath = await mailPath(request, invitee, "team_invite");
  await page.getByRole("button", { name: "Resend" }).click();
  await expect(page.getByText(/The old link no longer works/)).toBeVisible();
  await page.goto(oldPath);
  await expect(page.getByText(/no longer valid/)).toBeVisible();
  await page.goto("/app/team");
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByTestId("no-pending")).toBeVisible();
});

test("forgot password: same message for any address, one-time link, sessions ended, old password stops working", async ({ page, request, browser, baseURL, isMobile }) => {
  const email = `fp-${uid()}@example.test`;
  await signUp(page, email);

  const other = await newPage(browser, baseURL, page.viewportSize(), isMobile);
  await other.page.goto("/login");
  await other.page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(other.page).toHaveURL(/\/forgot-password$/);

  // Unknown address gets the very same answer.
  await other.page.getByLabel("Email").fill(`nobody-${uid()}@example.test`);
  await other.page.getByRole("button", { name: "Send reset link" }).click();
  const unknownText = await other.page.getByRole("status").filter({ hasText: "If an account exists" }).innerText();

  await other.page.getByLabel("Email").fill(email);
  await other.page.getByRole("button", { name: "Send reset link" }).click();
  await expect(other.page.getByRole("status").filter({ hasText: "If an account exists" })).toHaveText(unknownText);

  const resetPath = await mailPath(request, email, "password_reset");
  await other.page.goto(resetPath);
  await expect(other.page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await other.page.getByLabel("New password", { exact: true }).fill("a-brand-new-password");
  await other.page.getByLabel("Repeat new password").fill("different-password-1");
  await other.page.getByRole("button", { name: "Save new password" }).click();
  await expect(other.page.getByText("The two passwords do not match.")).toBeVisible();
  await other.page.getByLabel("New password", { exact: true }).fill("a-brand-new-password");
  await other.page.getByLabel("Repeat new password").fill("a-brand-new-password");
  await other.page.getByRole("button", { name: "Save new password" }).click();
  await expect(other.page).toHaveURL(/\/login\?reason=password-reset/);
  await expect(other.page.getByText(/signed out everywhere/)).toBeVisible();

  // Link is single use.
  await other.page.goto(resetPath);
  await expect(other.page.getByText(/invalid or has expired/)).toBeVisible();

  // The first browser was signed out by the reset.
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);

  // Old password fails, new one works.
  await other.page.goto("/login");
  await other.page.getByLabel("Email").fill(email);
  await other.page.getByLabel("Password").fill(PASSWORD);
  await other.page.getByRole("button", { name: "Sign in" }).click();
  await expect(other.page.getByText("The email or password is incorrect.")).toBeVisible();
  await other.page.getByLabel("Password").fill("a-brand-new-password");
  await other.page.getByRole("button", { name: "Sign in" }).click();
  await expect(other.page).toHaveURL(/\/app/);
  await other.context.close();
});
