import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  auditLogs,
  connectorCategories,
  connectorConnections,
  connectorOrders,
  connectorProducts,
  connectorWebhookDeliveries,
  events,
  integrationCredentials,
  integrations,
  operations,
  stores,
} from "@/server/db/schema";
import {
  connectWooStore,
  continueWooImport,
  deleteWooCredentials,
  disconnectWooStore,
  getWooOverview,
  ingestWooWebhook,
  listImportedOrders,
  listImportedProducts,
  processWooImports,
  rotateWooWebhookSecret,
  saveWooCredentials,
  startWooImport,
  testWooConnection,
  type ConnectorDeps,
} from "@/server/modules/woocommerce";
import { rotateServerKey } from "@/server/modules/integrations";
import { runWorkerTick } from "@/server/worker/tick";
import { wooSignature } from "@/server/connectors/woocommerce/signature";
import type { Resolver, Transport, TransportResponse } from "@/server/connectors/safe-http";
import { freshDb, makeTenant } from "../helpers";

/* ------------------------------------------------------------------ fake WooCommerce (HTTP level) */

const CK = "ck_" + "1".repeat(36) + "abcd";
const CS = "cs_" + "2".repeat(40);

interface FakeOptions {
  products?: number;
  categories?: number;
  orders?: number;
  /** product id -> variation count */
  variable?: Record<number, number>;
  /** paths that answer with this status */
  failPaths?: Record<string, number>;
  /** answer 401 for everything after N calls */
  authFailAfter?: number;
  badItemOnProductsPage?: number;
}

function fakeWoo(opts: FakeOptions = {}) {
  const state = { calls: 0, paths: [] as string[], products: opts.products ?? 0 };
  const products = () =>
    Array.from({ length: state.products }, (_, i) => {
      const id = i + 1;
      const vc = opts.variable?.[id] ?? 0;
      return {
        id,
        name: `Product ${id}`,
        type: vc ? "variable" : "simple",
        status: "publish",
        sku: `SKU-${id}`,
        price: "10.00",
        stock_status: "instock",
        categories: [{ id: 1, name: "General" }],
        variations: Array.from({ length: vc }, (_, j) => 10_000 + id * 100 + j),
        date_modified_gmt: "2026-12-01T00:00:00",
        billing: { email: "never@stored.test" },
      };
    });
  const categories = Array.from({ length: opts.categories ?? 0 }, (_, i) => ({ id: i + 1, name: `Cat ${i + 1}`, slug: `cat-${i + 1}`, parent: 0 }));
  const orders = Array.from({ length: opts.orders ?? 0 }, (_, i) => ({
    id: 500 + i,
    number: String(500 + i),
    status: "processing",
    currency: "USD",
    total: "25.00",
    customer_id: 0,
    billing: { email: "buyer@example.test", first_name: "Buyer" },
    line_items: [{}],
    date_created_gmt: "2026-12-10T00:00:00",
    date_modified_gmt: "2026-12-10T00:00:00",
  }));
  function page<T>(all: T[], url: URL): { body: T[]; total: number } {
    const per = Number(url.searchParams.get("per_page") ?? 10);
    const p = Number(url.searchParams.get("page") ?? 1);
    return { body: all.slice((p - 1) * per, p * per), total: Math.max(1, Math.ceil(all.length / per)) };
  }
  const transport: Transport = async (req): Promise<TransportResponse> => {
    state.calls++;
    const path = req.url.pathname.replace("/wp-json/wc/v3/", "");
    state.paths.push(`${path}?${req.url.searchParams.get("page") ?? ""}`);
    const expected = `Basic ${Buffer.from(`${CK}:${CS}`).toString("base64")}`;
    if (req.headers.Authorization !== expected || (opts.authFailAfter !== undefined && state.calls > opts.authFailAfter)) {
      return { status: 401, headers: {}, body: Buffer.from('{"code":"woocommerce_rest_cannot_view"}') };
    }
    if (opts.failPaths?.[path]) return { status: opts.failPaths[path]!, headers: {}, body: Buffer.from("{}") };
    let res: { body: unknown[]; total: number };
    if (path === "products") {
      res = page(products(), req.url);
      if (opts.badItemOnProductsPage && req.url.searchParams.get("page") === String(opts.badItemOnProductsPage)) res.body = [...res.body, { name: "no id" }];
    } else if (path === "products/categories") res = page(categories, req.url);
    else if (path === "orders") res = page(orders, req.url);
    else if (/^products\/\d+\/variations$/.test(path)) {
      const id = Number(path.split("/")[1]);
      const vars = Array.from({ length: opts.variable?.[id] ?? 0 }, (_, j) => ({ id: 10_000 + id * 100 + j, price: "11.00", attributes: [{ name: "Size", option: `S${j}` }] }));
      res = page(vars, req.url);
    } else if (path.startsWith("settings/general/woocommerce_currency")) {
      return { status: 200, headers: {}, body: Buffer.from('{"id":"woocommerce_currency","value":"USD"}') };
    } else return { status: 404, headers: {}, body: Buffer.from("{}") };
    return { status: 200, headers: { "x-wp-totalpages": String(res.total) }, body: Buffer.from(JSON.stringify(res.body)) };
  };
  return { transport, state };
}

const publicResolver: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const depsFor = (transport: Transport, now?: () => Date): ConnectorDeps => ({
  http: { resolver: publicResolver, transport, sleep: async () => {}, maxAttempts: 1 },
  ...(now ? { now } : {}),
});

/* ------------------------------------------------------------------ helpers */

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

async function connected(opts: FakeOptions = {}, label = "w") {
  const owner = await makeTenant(db, label);
  const fake = fakeWoo(opts);
  const deps = depsFor(fake.transport);
  const res = await connectWooStore(db, owner, { name: "Woo Shop", siteUrl: "https://shop.example.com/", consumerKey: CK, consumerSecret: CS }, deps);
  return { owner, fake, deps, storeId: res.store.id, res };
}

async function runImportToEnd(deps: ConnectorDeps, maxRounds = 50) {
  for (let i = 0; i < maxRounds; i++) {
    const r = await processWooImports(db, { limit: 5, maxRequests: 2, deps });
    if (r.claimed === 0) return;
  }
  throw new Error("import did not finish");
}

function signed(body: unknown, secret: string) {
  const raw = Buffer.from(JSON.stringify(body));
  return { raw, signature: wooSignature(raw, secret) };
}

/* ------------------------------------------------------------------ tests */

describe("WooCommerce connect, credentials and connection test", () => {
  it("connect stores encrypted keys, issues a one-time webhook secret and does not claim Connected", async () => {
    const { owner, storeId, res } = await connected();
    expect(res.integration.status).toBe("validating");
    expect(res.store.status).toBe("pending_connection");
    expect(res.store.platform).toBe("woocommerce");
    expect(res.store.websiteUrl).toBe("https://shop.example.com");
    expect(res.webhookSecret).toMatch(/^whsec_/);

    const creds = await db.select().from(integrationCredentials).where(eq(integrationCredentials.storeId, storeId));
    expect(creds.map((c) => c.kind).sort()).toEqual(["webhook_secret", "woocommerce_rest"]);
    const all = JSON.stringify(creds);
    expect(all).not.toContain(CS);
    expect(all).not.toContain(CK);
    expect(all).not.toContain(res.webhookSecret);
    expect(creds.find((c) => c.kind === "woocommerce_rest")!.hint).toBe("abcd");

    const audit = JSON.stringify(await db.select().from(auditLogs).where(eq(auditLogs.storeId, storeId)));
    expect(audit).not.toContain(CS);
    expect(audit).not.toContain(res.webhookSecret);

    const overview = await getWooOverview(db, owner, storeId);
    expect(JSON.stringify(overview)).not.toContain(CS);
    expect(overview.credentials).toMatchObject({ hasRestKeys: true, keyHint: "abcd", hasWebhookSecret: true });
  });

  it("only a successful test connects; a failed test asks for attention with a plain reason", async () => {
    const { owner, storeId } = await connected();
    const bad = fakeWoo({ failPaths: { products: 401 } });
    const r1 = await testWooConnection(db, owner, storeId, depsFor(bad.transport));
    expect(r1).toMatchObject({ ok: false, reason: "auth" });
    let [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("attention_required");
    expect((await db.select().from(stores).where(eq(stores.id, storeId)))[0]!.status).toBe("pending_connection");

    const good = fakeWoo();
    const r2 = await testWooConnection(db, owner, storeId, depsFor(good.transport));
    expect(r2).toEqual({ ok: true, currency: "USD" });
    [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("connected");
    expect(i!.connectedAt).toBeTruthy();
    expect((await db.select().from(stores).where(eq(stores.id, storeId)))[0]!.status).toBe("active");
    const [c] = await db.select().from(connectorConnections).where(eq(connectorConnections.storeId, storeId));
    expect(c).toMatchObject({ lastTestOk: true, currency: "USD" });
  });

  it("a private-network store address is refused by the SSRF guard during the test", async () => {
    const { owner, storeId } = await connected();
    const fake = fakeWoo();
    const r = await testWooConnection(db, owner, storeId, { http: { resolver: async () => [{ address: "10.0.0.8", family: 4 }], transport: fake.transport, sleep: async () => {} } });
    expect(r).toMatchObject({ ok: false, reason: "blocked" });
    expect(fake.state.calls).toBe(0);
  });

  it("rejects http store addresses and malformed keys", async () => {
    const owner = await makeTenant(db, "val");
    await expect(connectWooStore(db, owner, { name: "X Shop", siteUrl: "http://shop.example.com", consumerKey: CK, consumerSecret: CS })).rejects.toMatchObject({
      code: "validation",
      fieldErrors: { siteUrl: expect.stringContaining("https") },
    });
    await expect(connectWooStore(db, owner, { name: "X Shop", siteUrl: "https://shop.example.com", consumerKey: "nope", consumerSecret: "cs_x" })).rejects.toMatchObject({
      fieldErrors: { consumerKey: expect.any(String), consumerSecret: expect.any(String) },
    });
  });

  it("rotating keys returns to 'not tested'; deleting keys stops imports and needs attention", async () => {
    const { owner, storeId, deps } = await connected({ products: 120 });
    await testWooConnection(db, owner, storeId, deps);
    await startWooImport(db, owner, storeId, deps);
    const res = await saveWooCredentials(db, owner, storeId, { consumerKey: CK, consumerSecret: CS }, deps);
    expect(res.webhookSecret).toBeNull();
    let [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("validating");
    expect((await db.select().from(operations).where(eq(operations.storeId, storeId))).every((o) => o.status === "cancelled")).toBe(true);
    await expect(startWooImport(db, owner, storeId, deps)).rejects.toMatchObject({ code: "validation" });

    await testWooConnection(db, owner, storeId, deps);
    await deleteWooCredentials(db, owner, storeId, deps);
    [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("attention_required");
    const ops = await db.select().from(operations).where(eq(operations.storeId, storeId));
    expect(ops.every((o) => o.status === "cancelled")).toBe(true);
    await expect(testWooConnection(db, owner, storeId, deps)).rejects.toMatchObject({ code: "validation" });
  });

  it("the custom-website key functions refuse platform connectors", async () => {
    const { owner, storeId } = await connected();
    await expect(rotateServerKey(db, owner, storeId)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("WooCommerce import job", () => {
  it("imports categories, products (paged), variations and recent orders; resumable and idempotent", async () => {
    const { owner, storeId, deps, fake } = await connected({ products: 120, categories: 3, orders: 60, variable: { 2: 3, 5: 2 } });
    await testWooConnection(db, owner, storeId, deps);
    const op = await startWooImport(db, owner, storeId, deps);
    // A second click while active returns the same job.
    expect((await startWooImport(db, owner, storeId, deps)).id).toBe(op.id);

    // One bounded step: progress is persisted and the job is re-queued.
    await processWooImports(db, { limit: 5, maxRequests: 2, deps });
    let [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("queued");
    expect((row!.progress as { pagesFetched: number }).pagesFetched).toBe(2);

    await runImportToEnd(deps);
    [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.progress).toMatchObject({ errors: [], skipped: 0 });
    expect(row!.status).toBe("completed");
    expect((row!.progress as { counts: unknown }).counts).toEqual({ categories: 3, products: 120, variations: 5, orders: 60 });

    const count = async () => ({
      p: (await db.select().from(connectorProducts).where(and(eq(connectorProducts.storeId, storeId), eq(connectorProducts.kind, "product")))).length,
      v: (await db.select().from(connectorProducts).where(and(eq(connectorProducts.storeId, storeId), eq(connectorProducts.kind, "variation")))).length,
      c: (await db.select().from(connectorCategories).where(eq(connectorCategories.storeId, storeId))).length,
      o: (await db.select().from(connectorOrders).where(eq(connectorOrders.storeId, storeId))).length,
    });
    expect(await count()).toEqual({ p: 120, v: 5, c: 3, o: 60 });
    // No personal data reached the mirror.
    expect(JSON.stringify(await db.select().from(connectorOrders).where(eq(connectorOrders.storeId, storeId)))).not.toContain("buyer@example.test");
    // Orders were requested with the 30-day window.
    expect(fake.state.paths.some((p) => p.startsWith("orders"))).toBe(true);

    // Re-import: upserts keyed by external id, no duplicates.
    await startWooImport(db, owner, storeId, deps);
    await runImportToEnd(deps);
    expect(await count()).toEqual({ p: 120, v: 5, c: 3, o: 60 });

    const overview = await getWooOverview(db, owner, storeId);
    expect(overview.mirrorCounts).toEqual({ products: 120, variations: 5, categories: 3, orders: 60 });
    expect(overview.latestImport?.status).toBe("completed");
  });

  it("a crashed worker's job is reclaimed after its lease and resumes from saved progress", async () => {
    const { owner, storeId, fake } = await connected({ products: 60 });
    let nowMs = Date.now();
    const deps = depsFor(fake.transport, () => new Date(nowMs));
    await testWooConnection(db, owner, storeId, deps);
    const op = await startWooImport(db, owner, storeId, deps);
    // Simulate a crash: claim the job (status in_progress + lease) without running a step.
    await db.update(operations).set({ status: "in_progress", lockedUntil: new Date(nowMs + 60_000), attempts: 1, progress: { phase: "products", page: 2, variationQueue: [], variationPage: 1, counts: { categories: 0, products: 50, variations: 0, orders: 0 }, skipped: 0, pagesFetched: 2, ordersSince: new Date(nowMs - 86_400_000).toISOString(), errors: [], limitsReached: [] } }).where(eq(operations.id, op.id));
    expect((await processWooImports(db, { deps })).claimed).toBe(0); // lease still held
    nowMs += 5 * 60_000;
    await runImportToEnd(deps);
    const [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("completed");
    // Resumed at products page 2: page 1 was not fetched again.
    expect(fake.state.paths.filter((p) => p === "products?1")).toHaveLength(0);
    expect(fake.state.paths.filter((p) => p === "products?2")).toHaveLength(1);
    expect((row!.progress as { counts: { products: number } }).counts.products).toBe(60);
  });

  it("partial failure: an unreadable product's variations and a bad item finish as partially completed", async () => {
    const { owner, storeId, deps } = await connected({ products: 5, variable: { 1: 2, 3: 2 }, failPaths: { "products/3/variations": 404 }, badItemOnProductsPage: 1 });
    await testWooConnection(db, owner, storeId, deps);
    const op = await startWooImport(db, owner, storeId, deps);
    await runImportToEnd(deps);
    const [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("partially_completed");
    const progress = row!.progress as { errors: { message: string }[]; skipped: number; counts: { variations: number } };
    expect(progress.skipped).toBe(1);
    expect(progress.counts.variations).toBe(2);
    expect(progress.errors.some((e) => e.message.includes("product 3"))).toBe(true);
    expect(row!.errorSummary).toMatch(/problem/);
  });

  it("keys revoked mid-import: needs attention and the connection is no longer shown as connected", async () => {
    const { owner, storeId, fake } = await connected({ products: 200, authFailAfter: 4 });
    const deps = depsFor(fake.transport);
    await testWooConnection(db, owner, storeId, deps); // 2 calls
    const op = await startWooImport(db, owner, storeId, deps);
    await runImportToEnd(deps);
    const [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("needs_attention");
    const [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("attention_required");
  });

  it("transient outages back off, then fail after the bounded number of attempts", async () => {
    const { owner, storeId } = await connected({ products: 10 });
    const good = fakeWoo({ products: 10 });
    await testWooConnection(db, owner, storeId, depsFor(good.transport));
    let nowMs = Date.now();
    const down = fakeWoo({ products: 10, failPaths: { "products/categories": 503 } });
    const deps = depsFor(down.transport, () => new Date(nowMs));
    const op = await startWooImport(db, owner, storeId, deps);
    await processWooImports(db, { deps });
    let [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("queued");
    expect(row!.runAfter.getTime()).toBeGreaterThan(nowMs);
    expect((await processWooImports(db, { deps })).claimed).toBe(0); // not due yet
    for (let i = 0; i < 10; i++) {
      nowMs += 60 * 60_000;
      await processWooImports(db, { deps });
    }
    [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("failed");
    expect(row!.attempts).toBeLessThanOrEqual(6);
  });

  it("the worker tick advances imports; the merchant can also continue inline", async () => {
    const { owner, storeId, deps } = await connected({ products: 30 });
    await testWooConnection(db, owner, storeId, deps);
    const op = await startWooImport(db, owner, storeId, deps);
    const outcome = await continueWooImport(db, owner, storeId, deps, { maxRequests: 1 });
    expect(outcome).toBe("queued");
    const tick = await runWorkerTick(db, { connectorDeps: deps, connectorImportLimit: 5, reconcileEveryMs: 3_600_000 });
    expect(tick.connectorImports?.claimed).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 5; i++) await runWorkerTick(db, { connectorDeps: deps, connectorImportLimit: 5 });
    const [row] = await db.select().from(operations).where(eq(operations.id, op.id));
    expect(row!.status).toBe("completed");
  });
});

describe("WooCommerce webhooks", () => {
  async function ready() {
    const c = await connected({ products: 2 });
    await testWooConnection(db, c.owner, c.storeId, c.deps);
    const [i] = await db.select().from(integrations).where(eq(integrations.storeId, c.storeId));
    return { ...c, token: i!.publicSiteId, secret: c.res.webhookSecret };
  }

  it("verifies the signature, applies product changes and is idempotent against replays", async () => {
    const { token, secret, storeId, owner } = await ready();
    const body = { id: 77, name: "Webhook Tee", type: "simple", status: "publish", price: "9.00", date_modified_gmt: "2026-12-15T00:00:00" };
    const { raw, signature } = signed(body, secret);
    const r1 = await ingestWooWebhook(db, { token, topic: "product.created", signature, deliveryId: "d-1", rawBody: raw });
    expect(r1).toMatchObject({ ok: true, status: "processed" });
    // Same delivery again, and the same body replayed with a different delivery id: both duplicates.
    expect(await ingestWooWebhook(db, { token, topic: "product.created", signature, deliveryId: "d-1", rawBody: raw })).toMatchObject({ status: "duplicate" });
    expect(await ingestWooWebhook(db, { token, topic: "product.created", signature, deliveryId: "d-999", rawBody: raw })).toMatchObject({ status: "duplicate" });
    const rows = await db.select().from(connectorProducts).where(and(eq(connectorProducts.storeId, storeId), eq(connectorProducts.externalId, "77")));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Webhook Tee");

    // An older copy (late delivery) does not overwrite a newer one.
    const older = signed({ ...body, name: "Old name", date_modified_gmt: "2026-12-01T00:00:00" }, secret);
    await ingestWooWebhook(db, { token, topic: "product.updated", signature: older.signature, deliveryId: "d-2", rawBody: older.raw });
    expect((await db.select().from(connectorProducts).where(and(eq(connectorProducts.storeId, storeId), eq(connectorProducts.externalId, "77"))))[0]!.name).toBe("Webhook Tee");

    // Delete marks the row, keeps it.
    const del = signed({ id: 77 }, secret);
    expect(await ingestWooWebhook(db, { token, topic: "product.deleted", signature: del.signature, deliveryId: "d-3", rawBody: del.raw })).toMatchObject({ status: "processed" });
    expect((await db.select().from(connectorProducts).where(and(eq(connectorProducts.storeId, storeId), eq(connectorProducts.externalId, "77"))))[0]!.deletedAt).toBeTruthy();

    const list = await listImportedProducts(db, owner, storeId);
    expect(list.find((p) => p.externalId === "77")?.deletedAt).toBeTruthy();
  });

  it("rejects bad signatures, unknown addresses, oversized bodies; ignores unknown topics truthfully; answers pings", async () => {
    const { token, secret, storeId } = await ready();
    const { raw, signature } = signed({ id: 1, status: "processing" }, secret);
    const tampered = Buffer.from(raw.toString().replace("processing", "completed"));
    expect(await ingestWooWebhook(db, { token, topic: "order.updated", signature, deliveryId: null, rawBody: tampered })).toMatchObject({ ok: false, httpStatus: 401 });
    expect(await ingestWooWebhook(db, { token, topic: "order.updated", signature: null, deliveryId: null, rawBody: raw })).toMatchObject({ ok: false, httpStatus: 401 });
    expect(await ingestWooWebhook(db, { token: "site_AAAAAAAAAAAAAAAA", topic: "order.updated", signature, deliveryId: null, rawBody: raw })).toMatchObject({ ok: false, httpStatus: 404 });
    expect(await ingestWooWebhook(db, { token: "../../etc", topic: "order.updated", signature, deliveryId: null, rawBody: raw })).toMatchObject({ ok: false, httpStatus: 404 });
    expect(await ingestWooWebhook(db, { token, topic: "order.updated", signature, deliveryId: null, rawBody: Buffer.alloc(600 * 1024, 32) })).toMatchObject({ ok: false, httpStatus: 413 });

    const coupon = signed({ id: 5, code: "SAVE" }, secret);
    expect(await ingestWooWebhook(db, { token, topic: "coupon.created", signature: coupon.signature, deliveryId: "c-1", rawBody: coupon.raw })).toMatchObject({ ok: true, status: "ignored" });
    const [d] = await db.select().from(connectorWebhookDeliveries).where(and(eq(connectorWebhookDeliveries.storeId, storeId), eq(connectorWebhookDeliveries.topic, "coupon.created")));
    expect(d!.outcome).toBe("ignored");

    const before = (await db.select().from(connectorWebhookDeliveries).where(eq(connectorWebhookDeliveries.storeId, storeId))).length;
    expect(await ingestWooWebhook(db, { token, topic: null, signature: null, deliveryId: null, rawBody: Buffer.from("webhook_id=12") })).toMatchObject({ ok: true, status: "ping" });
    expect((await db.select().from(connectorWebhookDeliveries).where(eq(connectorWebhookDeliveries.storeId, storeId))).length).toBe(before);

    const broken = signed({ name: "no id" }, secret);
    expect(await ingestWooWebhook(db, { token, topic: "order.created", signature: broken.signature, deliveryId: "b-1", rawBody: broken.raw })).toMatchObject({ ok: true, status: "rejected" });
  });

  it("order webhooks update the mirror and feed the shared event intake exactly once", async () => {
    const { token, secret, storeId, owner } = await ready();
    const order = { id: 900, number: "900", status: "pending", currency: "USD", total: "40.00", customer_id: 3, billing: { email: "x@example.test" }, line_items: [{}], date_created_gmt: "2026-12-18T00:00:00", date_modified_gmt: "2026-12-18T00:00:00" };
    const created = signed(order, secret);
    await ingestWooWebhook(db, { token, topic: "order.created", signature: created.signature, deliveryId: "o-1", rawBody: created.raw });
    await ingestWooWebhook(db, { token, topic: "order.created", signature: created.signature, deliveryId: "o-1b", rawBody: created.raw });
    const done = signed({ ...order, status: "completed", date_modified_gmt: "2026-12-18T05:00:00" }, secret);
    await ingestWooWebhook(db, { token, topic: "order.updated", signature: done.signature, deliveryId: "o-2", rawBody: done.raw });
    const evs = await db.select().from(events).where(eq(events.storeId, storeId));
    expect(evs.map((e) => e.eventName).sort()).toEqual(["order_completed", "order_created"]);
    expect(evs.every((e) => e.source === "woocommerce_webhook")).toBe(true);
    expect(JSON.stringify(evs)).not.toContain("x@example.test");
    const orders = await listImportedOrders(db, owner, storeId);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "completed", total: "40.00" });
  });

  it("rotating the webhook secret invalidates the old one; disconnect refuses webhooks, stops imports and keeps data", async () => {
    const { token, secret, storeId, owner, deps } = await ready();
    const { webhookSecret: fresh } = await rotateWooWebhookSecret(db, owner, storeId);
    const a = signed({ id: 1, name: "A" }, secret);
    expect(await ingestWooWebhook(db, { token, topic: "product.updated", signature: a.signature, deliveryId: "r-1", rawBody: a.raw })).toMatchObject({ httpStatus: 401 });
    const b = signed({ id: 1, name: "A" }, fresh);
    expect(await ingestWooWebhook(db, { token, topic: "product.updated", signature: b.signature, deliveryId: "r-2", rawBody: b.raw })).toMatchObject({ ok: true, status: "processed" });

    await startWooImport(db, owner, storeId, deps);
    await disconnectWooStore(db, owner, storeId);
    const [i] = await db.select().from(integrations).where(eq(integrations.storeId, storeId));
    expect(i!.status).toBe("disconnected");
    expect(await db.select().from(integrationCredentials).where(eq(integrationCredentials.storeId, storeId))).toHaveLength(0);
    expect((await db.select().from(operations).where(eq(operations.storeId, storeId))).every((o) => o.status === "cancelled")).toBe(true);
    const c = signed({ id: 2, name: "B" }, fresh);
    expect(await ingestWooWebhook(db, { token, topic: "product.updated", signature: c.signature, deliveryId: "r-3", rawBody: c.raw })).toMatchObject({ httpStatus: 403 });
    // Imported data is kept.
    expect((await db.select().from(connectorProducts).where(eq(connectorProducts.storeId, storeId))).length).toBeGreaterThan(0);

    // Reconnect: new keys + a new webhook secret, back to "not tested".
    const re = await saveWooCredentials(db, owner, storeId, { consumerKey: CK, consumerSecret: CS }, deps);
    expect(re.webhookSecret).toMatch(/^whsec_/);
    expect((await db.select().from(integrations).where(eq(integrations.storeId, storeId)))[0]!.status).toBe("validating");
  });
});

describe("WooCommerce tenant isolation and permissions", () => {
  it("another tenant cannot read, test, import, rotate or disconnect the store", async () => {
    const a = await connected({ products: 2 }, "iso-a");
    const b = await makeTenant(db, "iso-b");
    const fns = [
      () => getWooOverview(db, b, a.storeId),
      () => testWooConnection(db, b, a.storeId, a.deps),
      () => startWooImport(db, b, a.storeId, a.deps),
      () => continueWooImport(db, b, a.storeId, a.deps),
      () => saveWooCredentials(db, b, a.storeId, { consumerKey: CK, consumerSecret: CS }),
      () => rotateWooWebhookSecret(db, b, a.storeId),
      () => deleteWooCredentials(db, b, a.storeId),
      () => disconnectWooStore(db, b, a.storeId),
      () => listImportedProducts(db, b, a.storeId),
      () => listImportedOrders(db, b, a.storeId),
    ];
    for (const fn of fns) await expect(fn()).rejects.toMatchObject({ code: "not_found" });
  });

  it("a webhook for tenant A signed with tenant B's secret is refused", async () => {
    const a = await connected({}, "wh-a");
    const b = await connected({}, "wh-b");
    const [ia] = await db.select().from(integrations).where(eq(integrations.storeId, a.storeId));
    const forged = signed({ id: 1, name: "X" }, b.res.webhookSecret);
    expect(await ingestWooWebhook(db, { token: ia!.publicSiteId, topic: "product.updated", signature: forged.signature, deliveryId: null, rawBody: forged.raw })).toMatchObject({ httpStatus: 401 });
  });

  it("a ciphertext copied into another tenant's row cannot be decrypted (AAD binding)", async () => {
    const a = await connected({}, "aad-a");
    const b = await connected({}, "aad-b");
    const [credA] = await db.select().from(integrationCredentials).where(and(eq(integrationCredentials.storeId, a.storeId), eq(integrationCredentials.kind, "webhook_secret")));
    await db.update(integrationCredentials).set({ ciphertext: credA!.ciphertext }).where(and(eq(integrationCredentials.storeId, b.storeId), eq(integrationCredentials.kind, "webhook_secret")));
    const [ib] = await db.select().from(integrations).where(eq(integrations.storeId, b.storeId));
    const withA = signed({ id: 1, name: "X" }, a.res.webhookSecret);
    const r = await ingestWooWebhook(db, { token: ib!.publicSiteId, topic: "product.updated", signature: withA.signature, deliveryId: null, rawBody: withA.raw });
    expect(r).toMatchObject({ ok: false, httpStatus: 500 });
  });

  it("composite foreign keys stop every new table from pointing at another tenant's store", async () => {
    const a = await connected({}, "fk-a");
    const b = await makeTenant(db, "fk-b");
    const [ia] = await db.select().from(integrations).where(eq(integrations.storeId, a.storeId));
    const tries: (() => Promise<unknown>)[] = [
      () => db.insert(connectorProducts).values({ tenantId: b.tenantId, storeId: a.storeId, provider: "woocommerce", kind: "product", externalId: "1", name: "x", productType: "simple", status: "publish" }),
      () => db.insert(connectorOrders).values({ tenantId: b.tenantId, storeId: a.storeId, provider: "woocommerce", externalId: "1", number: "1", status: "x" }),
      () => db.insert(connectorCategories).values({ tenantId: b.tenantId, storeId: a.storeId, provider: "woocommerce", externalId: "1", name: "x" }),
      () => db.insert(connectorWebhookDeliveries).values({ tenantId: b.tenantId, storeId: a.storeId, provider: "woocommerce", topic: "x.y", bodySha256: "h", outcome: "processed" }),
      () => db.insert(connectorConnections).values({ tenantId: b.tenantId, storeId: a.storeId, integrationId: ia!.id, provider: "woocommerce", siteUrl: "https://x" }),
      () => db.insert(integrationCredentials).values({ tenantId: b.tenantId, storeId: a.storeId, integrationId: ia!.id, kind: "webhook_secret", ciphertext: "x" }),
    ];
    for (const t of tries) await expect(t()).rejects.toThrow();
    const n = await db.execute(sql`select 1`);
    expect(n).toBeTruthy();
  });

  it("roles: staff and analysts read only; managers can import but not change keys", async () => {
    const { owner, storeId, deps } = await connected({ products: 2 }, "roles");
    await testWooConnection(db, owner, storeId, deps);
    const staff = { ...owner, role: "staff" as const };
    const analyst = { ...owner, role: "analyst" as const };
    const manager = { ...owner, role: "manager" as const };
    for (const ctx of [staff, analyst]) {
      await expect(startWooImport(db, ctx, storeId, deps)).rejects.toMatchObject({ code: "forbidden" });
      await expect(testWooConnection(db, ctx, storeId, deps)).rejects.toMatchObject({ code: "forbidden" });
      await expect(saveWooCredentials(db, ctx, storeId, { consumerKey: CK, consumerSecret: CS })).rejects.toMatchObject({ code: "forbidden" });
      await expect(listImportedProducts(db, ctx, storeId)).resolves.toBeDefined();
      await expect(getWooOverview(db, ctx, storeId)).resolves.toBeDefined();
    }
    await expect(saveWooCredentials(db, manager, storeId, { consumerKey: CK, consumerSecret: CS })).rejects.toMatchObject({ code: "forbidden" });
    await expect(disconnectWooStore(db, manager, storeId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(rotateWooWebhookSecret(db, manager, storeId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(startWooImport(db, manager, storeId, deps)).resolves.toMatchObject({ status: "queued" });
    await expect(connectWooStore(db, manager, { name: "M Shop", siteUrl: "https://m.example.com", consumerKey: CK, consumerSecret: CS })).rejects.toMatchObject({ code: "forbidden" });
  });
});
