// Captures founder-review screenshots of the main journeys against a running server.
// Usage: BASE_URL=http://localhost:3300 node scripts/screenshots.mjs [outDir]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import path from "node:path";

const base = process.env.BASE_URL ?? "http://localhost:3300";
const out = path.resolve(process.argv[2] ?? "screenshots");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const page = await desktop.newPage();
const shot = (p, name, full = false) => p.screenshot({ path: path.join(out, name), fullPage: full });

await page.goto(base + "/");
await shot(page, "01-home.png");

await page.goto(base + "/signup");
await page.getByLabel("Your name").fill("Priya Raman");
await page.getByLabel("Work email").fill(`priya-${Date.now()}@example.test`);
await page.getByLabel("Business or organization name").fill("Aurora Retail");
await page.getByLabel("Password").fill("correct-horse-battery");
await shot(page, "02-signup.png");
await page.getByRole("button", { name: "Create account" }).click();
await page.waitForURL(/onboarding$/);
await shot(page, "03-onboarding-choice.png");

await page.getByTestId("choose-create").click();
await page.getByLabel("Store name").fill("Aurora Goods");
await shot(page, "04-create-store.png");
await page.getByRole("button", { name: "Create draft store" }).click();
await page.waitForURL(/stores\//);
await shot(page, "05-native-store-draft.png", true);

await page.goto(base + "/app/onboarding/connect");
await page.getByLabel("Store name").fill("Aurora Online");
await page.getByLabel("Website address").fill("https://aurora.example.com");
await shot(page, "06-connect-store.png", true);
await page.getByRole("button", { name: "Create connection" }).click();
const secret = (await page.getByTestId("secret").textContent()).trim();
await shot(page, "07-credentials-once.png", true);
await page.getByTestId("go-to-store").click();
await page.waitForURL(/stores\//);
await shot(page, "08-waiting-for-first-event.png", true);

for (const [i, name] of ["order_created", "payment_completed"].entries()) {
  await page.request.post(base + "/api/v1/events", {
    headers: { Authorization: `Bearer ${secret}` },
    data: {
      event_id: `demo-${Date.now()}-${i}`,
      event_name: name,
      schema_version: 1,
      occurred_at: new Date().toISOString(),
      subject: { order_id: "1001" },
      data: { total: 1799, currency: "INR" },
    },
  });
}
await page.getByTestId("integration-status").getByText("Connected").waitFor({ timeout: 30000 });
await page.reload();
await shot(page, "09-connected-with-events.png", true);

await page.goto(base + "/app/stores");
await shot(page, "10-stores-list.png");
await page.goto(base + "/app/developers");
await shot(page, "11-developer-center.png", true);

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const m = await mobile.newPage();
await mobile.addCookies(await desktop.cookies());
await m.goto(base + "/app");
await shot(m, "12-mobile-overview.png");
await m.getByRole("button", { name: "Open navigation" }).click();
await shot(m, "13-mobile-nav.png");
await m.goto(page.url().replace("/app/developers", "/app/onboarding"));
await shot(m, "14-mobile-onboarding.png", true);

await browser.close();
console.log("saved to", out);
