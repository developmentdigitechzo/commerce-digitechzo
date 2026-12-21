import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { credentialsKey, decryptSecret, encryptSecret, lastFour, parseCredentialsKey, SecretBoxError } from "@/server/security/secret-box";
import { verifyWooSignature, wooSignature } from "@/server/connectors/woocommerce/signature";
import { assertSafeUrl, ConnectorHttpError, isPublicAddress, safeGet, type Resolver, type Transport, type TransportRequest } from "@/server/connectors/safe-http";
import { cleanAmount, cleanText, mapCategory, mapOrder, mapProduct, orderEventName, wooDate } from "@/server/connectors/woocommerce/mapping";
import { normalizeSiteUrl, wooConnector } from "@/server/connectors/woocommerce/client";
import { can } from "@/server/tenancy/permissions";
import { loadConfig } from "@/server/config";

const KEY = randomBytes(32);

describe("secret box (AES-256-GCM)", () => {
  it("round-trips and never contains the plaintext", () => {
    const ct = encryptSecret("cs_supersecretvalue1234567890", "t:s:woocommerce_rest", KEY);
    expect(ct.startsWith("v1.k1.")).toBe(true);
    expect(ct).not.toContain("supersecret");
    expect(decryptSecret(ct, "t:s:woocommerce_rest", KEY)).toBe("cs_supersecretvalue1234567890");
    // Fresh IV every time.
    expect(encryptSecret("x".repeat(20), "a", KEY)).not.toBe(encryptSecret("x".repeat(20), "a", KEY));
  });

  it("rejects tampered ciphertext, tag, IV, a different owner (AAD) and a different key", () => {
    const ct = encryptSecret("secret-value-123456", "tenantA:storeA:webhook_secret", KEY);
    const parts = ct.split(".");
    const flip = (s: string) => {
      const b = Buffer.from(s, "base64url");
      b[0] = b[0]! ^ 1;
      return b.toString("base64url");
    };
    for (const i of [2, 3, 4]) {
      const bad = [...parts];
      bad[i] = flip(bad[i]!);
      expect(() => decryptSecret(bad.join("."), "tenantA:storeA:webhook_secret", KEY)).toThrow(SecretBoxError);
    }
    expect(() => decryptSecret(ct, "tenantB:storeA:webhook_secret", KEY)).toThrow(SecretBoxError);
    expect(() => decryptSecret(ct, "tenantA:storeA:webhook_secret", randomBytes(32))).toThrow(SecretBoxError);
    expect(() => decryptSecret("v2.k1.a.b.c", "x", KEY)).toThrow(/Unsupported/);
  });

  it("error messages never include the secret", () => {
    const ct = encryptSecret("cs_dontleakme_0123456789", "a", KEY);
    try {
      decryptSecret(ct, "b", KEY);
    } catch (e) {
      expect(String(e)).not.toContain("dontleakme");
      expect(String(e)).not.toContain(ct);
    }
  });

  it("key parsing and production fail-closed", () => {
    expect(parseCredentialsKey(KEY.toString("base64"))?.equals(KEY)).toBe(true);
    expect(parseCredentialsKey(KEY.toString("base64url"))?.equals(KEY)).toBe(true);
    expect(parseCredentialsKey("too-short")).toBeNull();
    expect(parseCredentialsKey(randomBytes(16).toString("base64"))).toBeNull();
    expect(() => credentialsKey({ NODE_ENV: "production" })).toThrow(/required in production/);
    expect(() => credentialsKey({ NODE_ENV: "development", INTEGRATION_CREDENTIALS_KEY: "nope" })).toThrow(/32 bytes/);
    expect(credentialsKey({ NODE_ENV: "production", INTEGRATION_CREDENTIALS_KEY: KEY.toString("base64") }).equals(KEY)).toBe(true);
    expect(credentialsKey({ NODE_ENV: "test" }).length).toBe(32);
    expect(lastFour("ck_abcdefghijklmnop1234")).toBe("1234");
    expect(lastFour("short")).toBe("");
  });

  it("config validates the key format and refuses the e2e http exemption on a production database", () => {
    const base = { NODE_ENV: "production", DATABASE_URL: "postgres://u:p@h/db", APP_URL: "https://app.example.com", STORE_ROOT_DOMAIN: "shops.example.com" };
    expect(() => loadConfig({ ...base, INTEGRATION_CREDENTIALS_KEY: "bad" })).toThrow(/INTEGRATION_CREDENTIALS_KEY/);
    expect(() => loadConfig({ ...base, INTEGRATION_CREDENTIALS_KEY: KEY.toString("base64") })).not.toThrow();
    expect(() => loadConfig({ ...base, CONNECTOR_INSECURE_TEST_HOST: "127.0.0.1:4800" })).toThrow(/CONNECTOR_INSECURE_TEST_HOST/);
  });
});

describe("WooCommerce webhook signature", () => {
  const secret = "whsec_test_secret_value";
  const body = Buffer.from(JSON.stringify({ id: 42, status: "processing" }));

  it("accepts the exact signature", () => {
    expect(verifyWooSignature(body, wooSignature(body, secret), secret)).toBe(true);
  });
  it("rejects a tampered body, wrong secret, missing, malformed or truncated header", () => {
    const sig = wooSignature(body, secret);
    expect(verifyWooSignature(Buffer.from(body.toString().replace("42", "43")), sig, secret)).toBe(false);
    expect(verifyWooSignature(body, sig, "other")).toBe(false);
    expect(verifyWooSignature(body, null, secret)).toBe(false);
    expect(verifyWooSignature(body, "not base64!!", secret)).toBe(false);
    expect(verifyWooSignature(body, sig.slice(0, 20), secret)).toBe(false);
    expect(verifyWooSignature(body, sig + "AAAA", secret)).toBe(false);
    expect(verifyWooSignature(body, sig, "")).toBe(false);
  });
  it("is computed over raw bytes: re-serialized JSON does not verify", () => {
    const raw = Buffer.from('{"id":42,  "status":"processing"}');
    const sig = wooSignature(raw, secret);
    expect(verifyWooSignature(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))), sig, secret)).toBe(false);
  });
  it("a replayed delivery still verifies (replays are stopped by the idempotency ledger, see integration test)", () => {
    const sig = wooSignature(body, secret);
    expect(verifyWooSignature(body, sig, secret)).toBe(true);
    expect(verifyWooSignature(body, sig, secret)).toBe(true);
  });
});

describe("SSRF guard", () => {
  it("classifies addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "ff02::1", "fe80::1%eth0", "not-an-ip"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("validates URLs before any network activity", () => {
    expect(() => assertSafeUrl("http://shop.example.com")).toThrow(/https/);
    expect(() => assertSafeUrl("https://user:pw@shop.example.com")).toThrow(/user name/);
    expect(() => assertSafeUrl("https://shop.example.com:22/")).toThrow(/port/);
    expect(() => assertSafeUrl("ftp://x")).toThrow();
    expect(() => assertSafeUrl("nonsense")).toThrow(/valid URL/);
    expect(assertSafeUrl("https://shop.example.com:8443/x").hostname).toBe("shop.example.com");
    // The e2e exemption is exact host:port and loopback only.
    expect(assertSafeUrl("http://127.0.0.1:4801/x", "127.0.0.1:4801").protocol).toBe("http:");
    expect(() => assertSafeUrl("http://127.0.0.1:4802/x", "127.0.0.1:4801")).toThrow();
  });

  const publicResolver: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
  const ok = (body = "[]", status = 200, headers: Record<string, string> = {}): Transport => async () => ({ status, headers, body: Buffer.from(body) });
  const noSleep = async () => {};

  it("blocks hosts that resolve to private, loopback or metadata addresses (also mixed answers)", async () => {
    let calls = 0;
    const transport: Transport = async () => {
      calls++;
      return { status: 200, headers: {}, body: Buffer.from("[]") };
    };
    for (const answers of [
      [{ address: "127.0.0.1", family: 4 as const }],
      [{ address: "169.254.169.254", family: 4 as const }],
      [{ address: "::1", family: 6 as const }],
      [{ address: "93.184.216.34", family: 4 as const }, { address: "10.0.0.5", family: 4 as const }],
    ]) {
      await expect(safeGet("https://shop.example.com/x", {}, { resolver: async () => answers, transport, sleep: noSleep })).rejects.toMatchObject({ code: "blocked_address" });
    }
    for (const literal of ["https://127.0.0.1/", "https://[::1]/", "https://2130706433/", "https://0x7f.1/", "https://169.254.169.254/latest/meta-data"]) {
      await expect(safeGet(literal, {}, { resolver: publicResolver, transport, sleep: noSleep })).rejects.toMatchObject({ code: "blocked_address" });
    }
    expect(calls).toBe(0);
  });

  it("pins the connection to the checked address and re-checks on every retry (DNS rebinding)", async () => {
    const seen: TransportRequest[] = [];
    let lookups = 0;
    const rebinding: Resolver = async () => (++lookups === 1 ? [{ address: "93.184.216.34", family: 4 }] : [{ address: "127.0.0.1", family: 4 }]);
    const flaky: Transport = async (req) => {
      seen.push(req);
      return { status: 503, headers: {}, body: Buffer.from("") };
    };
    await expect(safeGet("https://shop.example.com/x", {}, { resolver: rebinding, transport: flaky, sleep: noSleep, maxAttempts: 3 })).rejects.toMatchObject({ code: "blocked_address" });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.address).toBe("93.184.216.34");
    expect(seen[0]!.url.hostname).toBe("shop.example.com");
  });

  it("never follows redirects", async () => {
    let calls = 0;
    const redirect: Transport = async () => {
      calls++;
      return { status: 302, headers: { location: "http://169.254.169.254/" }, body: Buffer.alloc(0) };
    };
    await expect(safeGet("https://shop.example.com/x", {}, { resolver: publicResolver, transport: redirect, sleep: noSleep })).rejects.toMatchObject({ code: "redirect" });
    expect(calls).toBe(1);
  });

  it("retries only transient failures, a bounded number of times, with backoff", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const t503: Transport = async () => {
      calls++;
      return { status: 503, headers: {}, body: Buffer.alloc(0) };
    };
    await expect(safeGet("https://shop.example.com/x", {}, { resolver: publicResolver, transport: t503, sleep: async (ms) => void sleeps.push(ms), maxAttempts: 3, backoffBaseMs: 100 })).rejects.toBeInstanceOf(ConnectorHttpError);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([100, 200]);

    calls = 0;
    const t404: Transport = async () => {
      calls++;
      return { status: 404, headers: {}, body: Buffer.from("{}") };
    };
    const res = await safeGet("https://shop.example.com/x", {}, { resolver: publicResolver, transport: t404, sleep: noSleep });
    expect(res.status).toBe(404);
    expect(calls).toBe(1);

    // Attempts are capped even if a caller asks for more.
    calls = 0;
    await expect(safeGet("https://shop.example.com/x", {}, { resolver: publicResolver, transport: t503, sleep: noSleep, maxAttempts: 99 })).rejects.toBeTruthy();
    expect(calls).toBe(5);
  });

  it("enforces the response size cap and surfaces DNS failures", async () => {
    await expect(safeGet("https://shop.example.com/x", {}, { resolver: publicResolver, transport: ok("x".repeat(5000)), sleep: noSleep, maxBytes: 1024 })).rejects.toMatchObject({ code: "too_large" });
    await expect(safeGet("https://nope.example.com/x", {}, { resolver: async () => { throw new Error("ENOTFOUND"); }, transport: ok(), sleep: noSleep, maxAttempts: 1 })).rejects.toMatchObject({ code: "dns_failed" });
  });

  it("the WooCommerce connection test maps failures to plain reasons", async () => {
    const creds = { siteUrl: "https://shop.example.com", consumerKey: "ck_" + "a".repeat(40), consumerSecret: "cs_" + "b".repeat(40) };
    const http = (t: Transport, resolver: Resolver = publicResolver) => ({ resolver, transport: t, sleep: noSleep, maxAttempts: 1 });
    expect(await wooConnector.testConnection(creds, http(ok("[]")))).toEqual({ ok: true, currency: null });
    expect((await wooConnector.testConnection(creds, http(ok("{}", 401)))).ok).toBe(false);
    expect(await wooConnector.testConnection(creds, http(ok("{}", 401)))).toMatchObject({ reason: "auth" });
    expect(await wooConnector.testConnection(creds, http(ok("{}", 404)))).toMatchObject({ reason: "not_found" });
    expect(await wooConnector.testConnection(creds, http(ok("<html>")))).toMatchObject({ reason: "invalid_response" });
    expect(await wooConnector.testConnection(creds, http(ok("[]", 301)))).toMatchObject({ reason: "redirect" });
    expect(await wooConnector.testConnection(creds, http(ok("[]"), async () => [{ address: "10.0.0.1", family: 4 }]))).toMatchObject({ reason: "blocked" });
    expect(await wooConnector.testConnection(creds, http(ok("", 500)))).toMatchObject({ reason: "unreachable" });
    // Basic auth header is sent; nothing else carries the secret.
    let auth = "";
    await wooConnector.testConnection(creds, http(async (r) => {
      auth = r.headers.Authorization ?? "";
      expect(r.url.toString()).not.toContain("cs_");
      return { status: 200, headers: {}, body: Buffer.from("[]") };
    }));
    expect(Buffer.from(auth.replace("Basic ", ""), "base64").toString()).toBe(`${creds.consumerKey}:${creds.consumerSecret}`);
  });
});

describe("WooCommerce mapping", () => {
  it("normalizes site URLs", () => {
    expect(normalizeSiteUrl("https://Shop.Example.com/")).toBe("https://shop.example.com");
    expect(normalizeSiteUrl("https://x.com/shop/wp-json/wc/v3?x=1#y")).toBe("https://x.com/shop");
  });

  it("cleans text and amounts", () => {
    expect(cleanText("<b>Blue &amp; Green</b>\u0000 tee")).toBe("Blue & Green tee");
    expect(cleanText("x".repeat(400)).length).toBe(300);
    expect(cleanText(42)).toBe("");
    expect(cleanAmount("19.99")).toBe("19.99");
    expect(cleanAmount("abc")).toBeNull();
    expect(cleanAmount(5)).toBe("5.00");
    expect(wooDate("2026-01-02T03:04:05")?.toISOString()).toBe("2026-01-02T03:04:05.000Z");
    expect(wooDate("garbage")).toBeNull();
  });

  it("maps products, variations and categories", () => {
    const p = mapProduct({ id: 10, name: "Classic Tee", type: "variable", status: "publish", sku: "TEE", price: "12.50", stock_status: "instock", categories: [{ id: 3, name: "Shirts" }], variations: [11, 12], date_modified_gmt: "2026-01-01T00:00:00", permalink: "javascript:alert(1)" });
    expect(p.ok && p.value).toMatchObject({ kind: "product", externalId: "10", productType: "variable", price: "12.50", variationIds: ["11", "12"], permalink: null, categories: [{ id: "3", name: "Shirts" }] });
    const v = mapProduct({ id: 11, name: "", attributes: [{ name: "Size", option: "M" }], price: "12.50" }, "10");
    expect(v.ok && v.value).toMatchObject({ kind: "variation", parentExternalId: "10", name: "M", productType: "variation" });
    expect(mapProduct({ name: "no id" }).ok).toBe(false);
    expect(mapProduct({ id: -1 }).ok).toBe(false);
    expect(mapCategory({ id: 3, name: "Shirts", parent: 0 })).toEqual({ ok: true, value: { externalId: "3", name: "Shirts", slug: "", parentExternalId: null } });
  });

  it("maps orders without personal data", () => {
    const o = mapOrder({
      id: 501,
      number: "501",
      status: "processing",
      currency: "INR",
      total: "999.00",
      customer_id: 7,
      billing: { email: "buyer@example.test", phone: "+10000000000", first_name: "Test" },
      shipping: { address_1: "1 Test Street" },
      line_items: [{}, {}],
      date_created_gmt: "2026-12-01T10:00:00",
    });
    expect(o.ok).toBe(true);
    const s = JSON.stringify(o);
    expect(s).not.toContain("buyer@example.test");
    expect(s).not.toContain("Test Street");
    expect(o.ok && o.value).toMatchObject({ externalId: "501", itemCount: 2, customerExternalId: "7", total: "999.00" });
    expect(orderEventName("order.created", "pending")).toBe("order_created");
    expect(orderEventName("order.updated", "completed")).toBe("order_completed");
    expect(orderEventName("order.updated", "cancelled")).toBe("order_cancelled");
    expect(orderEventName("order.updated", "processing")).toBeNull();
    expect(orderEventName("product.updated", "x")).toBeNull();
  });
});

describe("connector permissions", () => {
  it("matrix", () => {
    expect(can("owner", "connector.sync")).toBe(true);
    expect(can("admin", "connector.sync")).toBe(true);
    expect(can("manager", "connector.sync")).toBe(true);
    expect(can("staff", "connector.sync")).toBe(false);
    expect(can("analyst", "connector.sync")).toBe(false);
    for (const r of ["owner", "admin", "manager", "staff", "analyst"] as const) expect(can(r, "connector.data.read")).toBe(true);
    expect(can("manager", "integration.manage")).toBe(false);
  });
});
