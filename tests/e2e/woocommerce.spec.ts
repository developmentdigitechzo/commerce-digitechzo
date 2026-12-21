import { createHmac } from "node:crypto";
import http from "node:http";
import { expect, test, type Page } from "@playwright/test";

/**
 * Connect Existing Store: WooCommerce, end to end against a LOCAL fake WooCommerce server (no third-party call).
 * The app is started with CONNECTOR_INSECURE_TEST_HOST=127.0.0.1:<port> (playwright.config.ts), the only
 * address allowed over plain http.
 */
const WOO_PORT = Number(process.env.E2E_PORT ?? 3100) + 1000;
const CK = "ck_" + "e2e".repeat(12) + "wxyz";
const CS = "cs_" + "s3cr3t".repeat(7);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

let server: http.Server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${WOO_PORT}`);
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Basic ${Buffer.from(`${CK}:${CS}`).toString("base64")}`) return send(401, { code: "woocommerce_rest_cannot_view" });
    const path = url.pathname.replace("/wp-json/wc/v3/", "");
    const page = Number(url.searchParams.get("page") ?? 1);
    const list = (items: unknown[]) => send(200, page === 1 ? items : [], { "X-WP-TotalPages": "1" });
    if (path === "products") {
      return list([
        { id: 1, name: "Linen Shirt", type: "simple", status: "publish", sku: "LS-1", price: "40.00", stock_status: "instock", categories: [{ id: 9, name: "Shirts" }] },
        { id: 2, name: "Canvas Tote", type: "simple", status: "publish", sku: "CT-2", price: "15.00", stock_status: "outofstock" },
      ]);
    }
    if (path === "products/categories") return list([{ id: 9, name: "Shirts", slug: "shirts", parent: 0 }]);
    if (path === "orders") return list([{ id: 3001, number: "3001", status: "processing", currency: "USD", total: "55.00", line_items: [{}, {}], date_created_gmt: new Date().toISOString().slice(0, 19) }]);
    if (path === "settings/general/woocommerce_currency") return send(200, { id: "woocommerce_currency", value: "USD" });
    return send(404, { code: "rest_no_route" });
  });
  await new Promise<void>((resolve) => server.listen(WOO_PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function signUp(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Test Merchant");
  await page.getByLabel("Work email").fill(`woo-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Test Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test("merchant connects a WooCommerce store, imports, receives a signed webhook and disconnects", async ({ page, request }, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  await signUp(page);
  await page.getByTestId("choose-connect").click();
  await page.getByTestId("platform-woocommerce").click();
  await expect(page).toHaveURL(/platform=woocommerce/);
  await expect(page.getByTestId("platform-shopify")).toContainText("Not available yet");
  await noHorizontalOverflow(page);

  // Wrong keys first: validation errors are shown and nothing is created.
  await page.getByLabel("Store name").fill("Test Woo Shop");
  await page.getByLabel("Store address").fill(`http://127.0.0.1:${WOO_PORT}`);
  await page.getByLabel("Consumer key").fill("wrong");
  await page.getByLabel("Consumer secret").fill(CS);
  await page.getByRole("button", { name: "Save and test connection" }).click();
  await expect(page.getByText("Paste the Consumer key from WooCommerce")).toBeVisible();
  await expect(page.getByLabel("Store name")).toHaveValue("Test Woo Shop");
  // Keys are never echoed back.
  await expect(page.getByLabel("Consumer secret")).toHaveValue("");

  await page.getByLabel("Consumer key").fill(CK);
  await page.getByLabel("Consumer secret").fill(CS);
  await page.getByRole("button", { name: "Save and test connection" }).click();
  await expect(page.getByText("Connection test passed")).toBeVisible();
  const secret = (await page.getByTestId("webhook-secret").textContent())!.trim();
  const webhookUrl = (await page.getByTestId("webhook-url").textContent())!.trim();
  expect(secret).toMatch(/^whsec_/);
  expect(webhookUrl).toMatch(/\/api\/v1\/connectors\/woocommerce\/webhooks\/site_/);
  await noHorizontalOverflow(page);
  await page.getByTestId("go-to-connection").click();

  await expect(page.getByTestId("woo-status")).toHaveText("Connected");
  await expect(page.getByTestId("key-hint")).toContainText("wxyz");
  // The secret is never shown again.
  await expect(page.getByTestId("webhook-secret")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(CS);

  // Import (small store: finishes in the inline step).
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByTestId("import-status")).toHaveText("Completed");
  await expect(page.getByTestId("import-counts")).toContainText("2");
  await expect(page.getByTestId("source-label")).toHaveText("From WooCommerce · read-only");
  await expect(page.getByTestId("imported-products")).toContainText("Linen Shirt");
  await expect(page.getByTestId("imported-orders")).toContainText("#3001");
  await noHorizontalOverflow(page);

  // Signed webhook from "WooCommerce".
  const body = JSON.stringify({ id: 2, name: "Canvas Tote v2", type: "simple", status: "publish", price: "16.00", date_modified_gmt: "2030-01-01T00:00:00" });
  const signature = createHmac("sha256", secret).update(body).digest("base64");
  const ok = await request.post(webhookUrl, { data: body, headers: { "Content-Type": "application/json", "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Signature": signature, "X-WC-Webhook-Delivery-ID": `d-${uid()}` } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).status).toBe("processed");
  const bad = await request.post(webhookUrl, { data: body, headers: { "Content-Type": "application/json", "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Signature": "AAAA" + signature.slice(4) } });
  expect(bad.status()).toBe(401);
  await page.reload();
  await expect(page.getByTestId("last-webhook")).toContainText("Last delivery");
  await expect(page.getByTestId("imported-products")).toContainText("Canvas Tote v2");

  // Touch targets on phones.
  if (mobile) {
    for (const name of ["Test connection", "Replace keys", "Disconnect"]) {
      const box = await page.getByRole("button", { name, exact: true }).boundingBox();
      expect(box && box.height >= 44, name).toBeTruthy();
    }
  }

  // Disconnect keeps imported data, read-only.
  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await page.getByLabel("Type DISCONNECT to confirm").fill("DISCONNECT");
  await page.getByRole("button", { name: "Disconnect store" }).click();
  await expect(page.getByTestId("woo-status")).toHaveText("Disconnected");
  await page.reload();
  await expect(page.getByTestId("woo-status")).toHaveText("Disconnected");
  await expect(page.getByRole("button", { name: "Save keys and reconnect" })).toBeVisible();
  await expect(page.getByTestId("imported-products")).toContainText("Linen Shirt");
  const refused = await request.post(webhookUrl, { data: body, headers: { "Content-Type": "application/json", "X-WC-Webhook-Topic": "product.updated", "X-WC-Webhook-Signature": signature } });
  expect(refused.status()).toBe(403);
});
