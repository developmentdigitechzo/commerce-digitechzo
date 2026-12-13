// Captures the existing screens at 1440 / 768 / 390 against a running server.
// Usage: BASE_URL=http://localhost:3203 NODE_PATH=/opt/node-tools/node_modules node scripts/ui-shots.mjs <outDir>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const base = process.env.BASE_URL ?? "http://localhost:3203";
const out = path.resolve(process.argv[2] ?? "screenshots-ui/run");
mkdirSync(out, { recursive: true });
const widths = [
  [1440, 900],
  [768, 1024],
  [390, 844],
];

const browser = await chromium.launch();
const seedCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await seedCtx.newPage();
const overflow = [];
const shot = async (page, name, w) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 0) overflow.push(`${name}-${w}: +${over}px horizontal overflow`);
  return page.screenshot({ path: path.join(out, `${name}-${w}.png`), fullPage: true });
};

// Public pages
const pub = {};
for (const [w, h] of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const pg = await ctx.newPage();
  for (const [name, url] of [["home", "/"], ["login", "/login"], ["signup", "/signup"]]) {
    await pg.goto(base + url);
    await shot(pg, name, w);
  }
  await ctx.close();
}

// Seed
await p.goto(base + "/signup");
await p.getByLabel("Your name").fill("Priya Raman");
await p.getByLabel("Work email").fill(`shots-${Date.now()}@example.test`);
await p.getByLabel("Business or organization name").fill("Aurora Retail");
await p.getByLabel("Password").fill("correct-horse-battery");
await p.getByRole("button", { name: "Create account" }).click();
await p.waitForURL(/onboarding$/);
await p.getByTestId("choose-create").click();
await p.getByLabel("Store name").fill("Aurora Goods");
await p.getByRole("button", { name: "Create draft store" }).click();
await p.waitForURL(/stores\/[0-9a-f-]{36}$/);
const nativeUrl = p.url();
await p.goto(base + "/app/onboarding/connect");
await p.getByLabel("Store name").fill("Aurora Online");
await p.getByLabel("Website address").fill("https://aurora.example.com");
await p.getByRole("button", { name: "Create connection" }).click();
const secret = (await p.getByTestId("secret").textContent()).trim();
const credsShots = true;
await p.getByTestId("go-to-store").click();
await p.waitForURL(/stores\/[0-9a-f-]{36}$/);
const pendingUrl = p.url();
for (const [w, h] of widths) {
  await p.setViewportSize({ width: w, height: h });
  await p.goto(pendingUrl);
  await shot(p, "store-waiting", w);
}
for (const [i, name] of ["order_created", "payment_completed", "cart_updated"].entries()) {
  await p.request.post(base + "/api/v1/events", {
    headers: { Authorization: `Bearer ${secret}` },
    data: { event_id: `shots-${Date.now()}-${i}`, event_name: name, schema_version: 1, occurred_at: new Date().toISOString(), subject: { order_id: "1001" }, data: { total: 1799, currency: "INR" } },
  });
}
await p.getByTestId("integration-status").getByText("Connected").waitFor({ timeout: 30000 });

const state = await seedCtx.storageState();
for (const [w, h] of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, storageState: state, isMobile: w < 500, hasTouch: w < 500 });
  const pg = await ctx.newPage();
  for (const [name, url] of [
    ["overview", "/app"],
    ["stores", "/app/stores"],
    ["store-connected", pendingUrl.replace(base, "")],
    ["store-native", nativeUrl.replace(base, "")],
    ["developers", "/app/developers"],
    ["onboarding", "/app/onboarding"],
    ["onboarding-create", "/app/onboarding/create"],
    ["onboarding-connect", "/app/onboarding/connect"],
    ["not-found", "/app/stores/00000000-0000-0000-0000-000000000000"],
  ]) {
    await pg.goto(base + url);
    await shot(pg, name, w);
  }
  if (w < 1024) {
    await pg.goto(base + "/app");
    await pg.getByRole("button", { name: "Open navigation" }).click();
    await pg.screenshot({ path: path.join(out, `drawer-${w}.png`) });
  }
  await pg.goto(base + "/app");
  await pg.getByRole("button", { name: /Switch store/ }).click();
  await pg.screenshot({ path: path.join(out, `switcher-${w}.png`) });
  await ctx.close();
}
// credentials panel (fresh connect)
for (const [w, h] of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, storageState: state });
  const pg = await ctx.newPage();
  await pg.goto(base + "/app/onboarding/connect");
  await pg.getByLabel("Store name").fill("Creds Demo");
  await pg.getByLabel("Website address").fill("https://creds.example.com");
  await pg.getByRole("button", { name: "Create connection" }).click();
  await pg.getByTestId("secret").waitFor();
  await shot(pg, "credentials", w);
  await ctx.close();
}
await browser.close();
console.log("saved", out);
console.log(overflow.length ? overflow.join("\n") : "no horizontal page overflow at 1440/768/390");
