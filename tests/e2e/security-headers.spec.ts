import { expect, test, type Page } from "@playwright/test";

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Collects CSP violations (DOM event + console) so a blocked script/style fails the test. */
async function watchCsp(page: Page) {
  const violations: string[] = [];
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) violations.push(m.text());
  });
  return {
    async collect() {
      const dom = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
      return [...violations, ...dom];
    },
  };
}

test("every response carries the security headers and a per-request nonce CSP", async ({ request }) => {
  const a = await request.get("/login");
  const b = await request.get("/login");
  for (const res of [a, b]) {
    const h = res.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["strict-transport-security"]).toBeUndefined(); // HSTS_ENABLED is off in e2e
    expect(h["x-powered-by"]).toBeUndefined();
    expect(h["x-robots-tag"]).toBeUndefined();
    const csp = h["content-security-policy"] ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  }
  const nonce = (r: typeof a) => /'nonce-([^']+)'/.exec(r.headers()["content-security-policy"] ?? "")?.[1];
  expect(nonce(a)).toBeTruthy();
  expect(nonce(a)).not.toBe(nonce(b));
  // The nonce is actually stamped on the page's inline scripts.
  const html = await a.text();
  expect(html).toContain(`nonce="${nonce(a)}"`);
});

test("API and unknown storefront responses are also covered", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.headers()["content-security-policy"]).toContain("default-src 'self'");
  const ready = await request.get("/api/ready");
  expect(ready.status()).toBe(200);
  expect(await ready.json()).toMatchObject({ status: "ready", checks: { database: "ok", migrations: "ok" } });
  const missing = await request.get("/s/no-such-store-here");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});

test("positive control: the policy really blocks injected inline script, event handlers and <style>", async ({ page }) => {
  const csp = await watchCsp(page);
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const w = window as unknown as { __pwned?: string[] };
    w.__pwned = [];
    const s = document.createElement("script");
    s.textContent = "window.__pwned.push('inline-script')";
    document.body.appendChild(s);
    document.body.insertAdjacentHTML("beforeend", '<img src="data:," onerror="window.__pwned.push(\'handler\')">');
    const st = document.createElement("style");
    st.textContent = "body{outline:3px solid red}";
    document.head.appendChild(st);
  });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __pwned: string[] }).__pwned)).toEqual([]);
  const seen = (await csp.collect()).join("|");
  expect(seen).toMatch(/script-src/);
  expect(seen).toMatch(/style-src/);
});

test("pages hydrate and navigate with no CSP violations (public + signed-in)", async ({ page }, info) => {
  const csp = await watchCsp(page);
  for (const path of ["/", "/login", "/signup", "/pricing"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await csp.collect(), `CSP violations on ${path}`).toEqual([]);
  }

  // Own rate-limit bucket (the sign-up limiter is per IP and shared by the whole e2e run).
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.77.${info.project.name === "mobile" ? 2 : 1}.${Math.floor(Math.random() * 200) + 1}` });
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Your name").fill("Csp Tester");
  await page.getByLabel("Work email").fill(`csp-${uid()}@example.test`);
  await page.getByLabel("Business or organization name").fill("Csp Retail");
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/); // client JS (server action + redirect) works under the CSP
  await page.getByTestId("choose-create").click();
  await page.getByLabel("Store name").fill("Csp Goods");
  await page.getByLabel("Country / region").selectOption("IN");
  await page.getByRole("button", { name: "Create draft store" }).click();
  await expect(page).toHaveURL(/\/app\/stores\/[0-9a-f-]{36}$/);
  const storeUrl = page.url();
  for (const path of ["", "/storefront", "/preview", "/products"]) {
    await page.goto(`${storeUrl}${path}`);
    await page.waitForLoadState("networkidle");
    expect(await csp.collect(), `CSP violations on store${path}`).toEqual([]);
  }
  for (const path of ["/app", "/app/developers", "/app/stores"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await csp.collect(), `CSP violations on ${path}`).toEqual([]);
  }
});
