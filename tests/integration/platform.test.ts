import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  aiTenantLimits,
  aiUsage,
  auditLogs,
  operations,
  orders,
  platformAdminSessions,
  platformAdmins,
  platformAuditLogs,
  stores,
  usageCounters,
} from "@/server/db/schema";
import { resolveSession, signOut } from "@/server/modules/accounts";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { placeOrder } from "@/server/modules/orders";
import {
  PLATFORM_SESSION_TTL_MS,
  createPlatformAdmin,
  platformSignIn,
  platformSignOut,
  resolvePlatformSession,
} from "@/server/modules/platform-auth";
import { getPlatformOverview, getPlatformTenantDetail, listPlatformActivity, listPlatformTenants } from "@/server/modules/platform-admin";
import { RateLimiter } from "@/server/security/rate-limit";
import { sha256 } from "@/server/security/crypto";
import type { PlatformContext } from "@/server/platform/permissions";
import { createFirstPlatformAdmin } from "../../scripts/create-platform-admin";
import { freshDb, makeTenant } from "../helpers";
import { signInWith2fa } from "../platform-2fa-helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const PASSWORD = "Correct-Horse-Battery-9";
let n = 0;
const roomy = () => ({ perIp: new RateLimiter(1000, 1000), perEmail: new RateLimiter(1000, 1000) });

async function admin(role: "platform_owner" | "platform_support_readonly" = "platform_owner") {
  const email = `staff${++n}-${Date.now()}@example.test`;
  const a = await createPlatformAdmin(db, { email, name: "Staff", password: PASSWORD, role });
  const s = await signInWith2fa(db, email, PASSWORD, "203.0.113.5", roomy());
  const ctx = (await resolvePlatformSession(db, s.token))!;
  return { a, email, token: s.token, ctx };
}

describe("platform sign-in", () => {
  it("signs in, stores only a hash of the token, expires after 8 hours absolutely", async () => {
    const { token, ctx, a } = await admin();
    expect(ctx).toMatchObject({ adminId: a.id, role: "platform_owner" });
    const [row] = await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.id, sha256(token)));
    expect(row).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(token);
    const ttl = row!.expiresAt.getTime() - row!.createdAt.getTime();
    expect(Math.abs(ttl - PLATFORM_SESSION_TTL_MS)).toBeLessThan(5000);
    expect(PLATFORM_SESSION_TTL_MS).toBe(8 * 60 * 60 * 1000);
    // Resolving never extends the session.
    await resolvePlatformSession(db, token);
    const [again] = await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.id, sha256(token)));
    expect(again!.expiresAt.getTime()).toBe(row!.expiresAt.getTime());
  });

  it("a session past its expiry resolves to nothing", async () => {
    const { token } = await admin();
    await db.update(platformAdminSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(platformAdminSessions.id, sha256(token)));
    expect(await resolvePlatformSession(db, token)).toBeNull();
  });

  it("a disabled admin loses access immediately", async () => {
    const { token, a } = await admin();
    await db.update(platformAdmins).set({ status: "disabled" }).where(eq(platformAdmins.id, a.id));
    expect(await resolvePlatformSession(db, token)).toBeNull();
  });

  it("logout deletes the session row and writes an audit row", async () => {
    const { token, a } = await admin();
    await platformSignOut(db, token);
    expect(await resolvePlatformSession(db, token)).toBeNull();
    expect(await db.select().from(platformAdminSessions).where(eq(platformAdminSessions.id, sha256(token)))).toHaveLength(0);
    const rows = await db.select().from(platformAuditLogs).where(and(eq(platformAuditLogs.adminId, a.id), eq(platformAuditLogs.action, "platform.logout")));
    expect(rows).toHaveLength(1);
  });

  it("wrong password and unknown email give the same generic error, and both are audited without the password", async () => {
    const { email, a } = await admin();
    const bad = "Totally-Wrong-Attempt-1";
    const e1 = await platformSignIn(db, { email, password: bad, ip: "198.51.100.7" }, roomy()).catch((e) => e);
    const e2 = await platformSignIn(db, { email: "nobody@example.test", password: bad, ip: "198.51.100.7" }, roomy()).catch((e) => e);
    expect(e1).toMatchObject({ code: "unauthenticated", message: "The email or password is incorrect." });
    expect(e2).toMatchObject({ code: "unauthenticated", message: e1.message });
    const fails = await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.action, "platform.login.failed"));
    expect(fails.length).toBeGreaterThanOrEqual(2);
    const dump = JSON.stringify(await db.select().from(platformAuditLogs));
    expect(dump).not.toContain(bad);
    expect(dump).not.toContain("nobody@example.test"); // only a hash prefix of the email is kept
    expect(fails.some((f) => f.adminId === a.id)).toBe(true);
    expect(fails.some((f) => f.adminId === null && f.subject === sha256("nobody@example.test").slice(0, 16))).toBe(true);
  });

  it("success is audited and the password hash is scrypt, never the password", async () => {
    const { a } = await admin();
    expect((await db.select().from(platformAuditLogs).where(and(eq(platformAuditLogs.adminId, a.id), eq(platformAuditLogs.action, "platform.login.succeeded")))).length).toBe(1);
    const [row] = await db.select().from(platformAdmins).where(eq(platformAdmins.id, a.id));
    expect(row!.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(row!.passwordHash).not.toContain(PASSWORD);
  });

  it("rate limits per IP and per email, even for the right password, and audits the block", async () => {
    const { email } = await admin();
    const lim = { perIp: new RateLimiter(2, 0.0001), perEmail: new RateLimiter(1000, 1000) };
    await platformSignIn(db, { email, password: PASSWORD, ip: "192.0.2.1" }, lim);
    await platformSignIn(db, { email, password: PASSWORD, ip: "192.0.2.1" }, lim);
    await expect(platformSignIn(db, { email, password: PASSWORD, ip: "192.0.2.1" }, lim)).rejects.toMatchObject({ code: "rate_limited" });
    // Another IP is not affected by the first IP's bucket.
    await expect(platformSignIn(db, { email, password: PASSWORD, ip: "192.0.2.2" }, lim)).resolves.toBeTruthy();

    const lim2 = { perIp: new RateLimiter(1000, 1000), perEmail: new RateLimiter(2, 0.0001) };
    for (let i = 0; i < 2; i++) await platformSignIn(db, { email, password: "Wrong-Password-123", ip: `192.0.2.${10 + i}` }, lim2).catch(() => undefined);
    await expect(platformSignIn(db, { email, password: PASSWORD, ip: "192.0.2.50" }, lim2)).rejects.toMatchObject({ code: "rate_limited" });
    const blocked = await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.action, "platform.login.rate_limited"));
    expect(blocked.length).toBeGreaterThanOrEqual(2);
  });

  it("validates input shape without revealing which part", async () => {
    await expect(platformSignIn(db, { email: "not-an-email", password: "x", ip: "1.1.1.1" }, roomy())).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(platformSignIn(db, { email: "a@example.test", password: "", ip: "1.1.1.1" }, roomy())).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("createPlatformAdmin refuses a duplicate email and a weak password", async () => {
    const { email } = await admin();
    await expect(createPlatformAdmin(db, { email: email.toUpperCase(), name: "Dup", password: PASSWORD })).rejects.toMatchObject({ code: "conflict" });
    await expect(createPlatformAdmin(db, { email: "weak@example.test", name: "Weak", password: "short" })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("two identities never cross", () => {
  it("a merchant session token is not a platform session and the reverse", async () => {
    const m = await makeTenant(db, "cross");
    const p = await admin();
    expect(await resolvePlatformSession(db, m.token)).toBeNull();
    expect(await resolveSession(db, p.token)).toBeNull();
    // Signing the merchant out leaves the platform session untouched.
    await signOut(db, m.token);
    expect(await resolvePlatformSession(db, p.token)).not.toBeNull();
  });
});

async function shopWithOrder(label: string) {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, { name: `${label} shop`, country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false });
  const product = await createProduct(db, ctx, store.id, { name: "Zebra Secret Scarf", basePriceMinor: 49900, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `ZSS-${++n}`, title: "Default", initialStock: 10 });
  const r = await placeOrder(db, {
    storeId: store.id,
    idempotencyKey: `idem-${label}-${n}`,
    lines: [{ variantId: variant.id, quantity: 1 }],
    customer: { name: "Ximena Privacytest", email: `ximena.${n}@buyer.example`, phone: "+919876500011", marketingConsent: false },
    shippingAddress: { line1: "77 Hidden Lane", city: "Pune", state: "MH", postalCode: "411099", country: "in" },
    paymentMethod: "cod",
  });
  return { ctx, store, product, order: r.order };
}

describe("platform views", () => {
  it("overview counts tenants, stores by status, recent orders, queue and database", async () => {
    const o = await admin();
    const s = await shopWithOrder("ov");
    const now = new Date();
    // One order 10 days old, one 40 days old (not in the 7-day window / outside 30).
    const [first] = await db.select().from(orders).where(eq(orders.id, s.order.id));
    await db.update(orders).set({ placedAt: new Date(now.getTime() - 10 * 86400_000) }).where(eq(orders.id, first!.id));
    const before = await getPlatformOverview(db, o.ctx, now);
    expect(before.tenants).toBeGreaterThanOrEqual(1);
    expect(before.storesByStatus.find((x) => x.status === "active")!.count).toBeGreaterThanOrEqual(1);
    expect(before.orders.last30Days).toBeGreaterThanOrEqual(1);
    expect(before.orders.last7Days).toBe(before.orders.last30Days - 1);
    expect(before.database).toBe("ok");
    expect(before.resources).toEqual({ cpu: "not_measured", memory: "not_measured", disk: "not_measured", bandwidth: "not_measured" });

    await db.insert(operations).values({ tenantId: s.ctx.tenantId, kind: "test.job", status: "queued", createdAt: new Date(now.getTime() - 3600_000) });
    const after = await getPlatformOverview(db, o.ctx, now);
    expect(after.queue.depth).toBeGreaterThanOrEqual(1);
    expect(after.queue.oldestQueuedAgeSeconds).toBeGreaterThanOrEqual(3590);
  });

  it("tenant list: columns, search, sort, pagination bounds", async () => {
    const o = await admin();
    const a = await shopWithOrder("listalpha");
    const b = await makeTenant(db, "listbeta");
    await db.insert(aiUsage).values({
      tenantId: a.ctx.tenantId, requestId: `r-${n}`, featureKey: "f", taskType: "t", status: "succeeded", inputUnits: 100, outputUnits: 50,
      costEstimateMicros: 2_500_000, currency: "USD", traceId: "tr", requestedAt: new Date(),
    });
    const r = await listPlatformTenants(db, o.ctx, { q: "listalpha" });
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ id: a.ctx.tenantId, name: "Org listalpha", members: 1, stores: 1, products: 1, orders30d: 1, aiUnits30d: 150, status: "active" });
    expect(r.rows[0]!.aiCost30d).toEqual([{ currency: "USD", micros: 2_500_000 }]);
    expect(r.total).toBe(1);

    const rb = await listPlatformTenants(db, o.ctx, { q: "LISTBETA" });
    expect(rb.rows.map((x) => x.id)).toEqual([b.tenantId]);
    expect(rb.rows[0]).toMatchObject({ products: 0, orders30d: 0, aiUnits30d: 0, aiCost30d: [] });

    // % and _ are literals, not wildcards.
    expect((await listPlatformTenants(db, o.ctx, { q: "%" })).rows).toHaveLength(0);
    expect((await listPlatformTenants(db, o.ctx, { q: "list_lpha" })).rows).toHaveLength(0);

    // Sort by usage: orders first.
    const byOrders = await listPlatformTenants(db, o.ctx, { sort: "orders" });
    expect(byOrders.rows[0]!.orders30d).toBeGreaterThanOrEqual(byOrders.rows.at(-1)!.orders30d);
    const byAi = await listPlatformTenants(db, o.ctx, { sort: "ai" });
    expect(byAi.rows[0]!.id).toBe(a.ctx.tenantId);
  });

  it("page size is capped at 50, page is clamped, junk sort falls back", async () => {
    const o = await admin();
    for (let i = 0; i < 3; i++) await makeTenant(db, "bulk");
    const big = await listPlatformTenants(db, o.ctx, { pageSize: 100000, page: -4, sort: "'; drop table tenants" as never });
    expect(big.pageSize).toBe(50);
    expect(big.page).toBe(1);
    expect(big.sort).toBe("created");
    expect(big.rows.length).toBeLessThanOrEqual(50);
    const tiny = await listPlatformTenants(db, o.ctx, { pageSize: 2 });
    expect(tiny.rows).toHaveLength(2);
    expect(tiny.totalPages).toBe(Math.ceil(tiny.total / 2));
    const far = await listPlatformTenants(db, o.ctx, { pageSize: 2, page: 9_999_999 });
    expect(far.rows).toHaveLength(0);
    const long = await listPlatformTenants(db, o.ctx, { q: "x".repeat(5000) });
    expect(long.rows).toHaveLength(0);
  });

  it("tenant detail: stores, usage, AI cap vs usage, audit action names, role counts; a read is audited", async () => {
    const o = await admin();
    const s = await shopWithOrder("detail");
    await db.insert(aiTenantLimits).values({ tenantId: s.ctx.tenantId, monthlyUnitCap: 1000 });
    await db.insert(aiUsage).values({
      tenantId: s.ctx.tenantId, requestId: `d-${n}`, featureKey: "f", taskType: "t", status: "succeeded", inputUnits: 200, outputUnits: 100, traceId: "tr", requestedAt: new Date(),
    });
    await db.insert(usageCounters).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, metric: "events_received", period: new Date().toISOString().slice(0, 10), quantity: 7, accuracy: "exact", source: "test" });
    const d = await getPlatformTenantDetail(db, o.ctx, s.ctx.tenantId);
    expect(d.tenant).toMatchObject({ id: s.ctx.tenantId, name: "Org detail", status: "active" });
    expect(d.stores).toEqual([expect.objectContaining({ name: "detail shop", mode: "native", status: "active", slug: expect.any(String) })]);
    expect(d.roles).toEqual([{ role: "owner", count: 1 }]);
    expect(d.ai.cap).toBe(1000);
    expect(d.ai.usedUnits).toBe(300);
    expect(d.ai.usedPct).toBe(30);
    expect(d.usage.find((u) => u.metric === "events_received")!.quantity).toBe(7);
    expect(d.recentActions.length).toBeGreaterThan(0);
    expect(d.recentActions.every((x) => Object.keys(x).sort().join() === "action,at")).toBe(true);
    expect(d.recentActions.map((x) => x.action)).toContain("order.placed");
    const viewed = await db.select().from(platformAuditLogs).where(and(eq(platformAuditLogs.adminId, o.a.id), eq(platformAuditLogs.action, "platform.tenant.viewed"), eq(platformAuditLogs.targetTenantId, s.ctx.tenantId)));
    expect(viewed).toHaveLength(1);
  });

  it("unknown, malformed or foreign ids are not_found and write no view audit row", async () => {
    const o = await admin();
    const before = (await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.action, "platform.tenant.viewed"))).length;
    for (const id of [crypto.randomUUID(), "not-a-uuid", "", "1; select 1", "' or 1=1 --"]) {
      await expect(getPlatformTenantDetail(db, o.ctx, id)).rejects.toMatchObject({ code: "not_found" });
    }
    const after = (await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.action, "platform.tenant.viewed"))).length;
    expect(after).toBe(before);
  });

  it("platform activity lists the latest 20 action names, owner only", async () => {
    const o = await admin("platform_owner");
    const support = await admin("platform_support_readonly");
    const list = await listPlatformActivity(db, o.ctx);
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(20);
    expect(Object.keys(list[0]!).sort()).toEqual(["action", "at", "by"]);
    await expect(listPlatformActivity(db, support.ctx)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("every service refuses a caller without the action, and read-only support can read the three views", async () => {
    const support = await admin("platform_support_readonly");
    await expect(getPlatformOverview(db, support.ctx)).resolves.toBeTruthy();
    await expect(listPlatformTenants(db, support.ctx, {})).resolves.toBeTruthy();
    const forged: PlatformContext = { adminId: support.ctx.adminId, email: "x@example.test", role: "nobody" as never };
    await expect(getPlatformOverview(db, forged)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listPlatformTenants(db, forged, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(getPlatformTenantDetail(db, forged, crypto.randomUUID())).rejects.toMatchObject({ code: "forbidden" });
    await expect(listPlatformActivity(db, forged)).rejects.toMatchObject({ code: "forbidden" });
  });
});

const FORBIDDEN_KEYS = [
  "contactName", "contactEmail", "contactPhone", "shippingAddress", "email", "phone", "address", "passwordHash", "secretHash",
  "token", "sessionId", "apiKey", "body", "customer", "customerName", "lines", "items", "payload", "summary", "line1", "postalCode",
];
function walkKeys(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => walkKeys(x, out));
  else if (v && typeof v === "object" && !(v instanceof Date)) {
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      walkKeys(x, out);
    }
  }
  return out;
}

describe("privacy: platform staff never see buyer or secret data", () => {
  it("no view object contains buyer personal data, order contents, hashes or tokens", async () => {
    const o = await admin();
    const s = await shopWithOrder("privacy");
    // The merchant owner's own email/name must not leak either (only counts are shown).
    const views = {
      overview: await getPlatformOverview(db, o.ctx),
      list: await listPlatformTenants(db, o.ctx, { q: "privacy" }),
      detail: await getPlatformTenantDetail(db, o.ctx, s.ctx.tenantId),
      activity: await listPlatformActivity(db, o.ctx),
    };
    expect(views.list.rows).toHaveLength(1);
    const json = JSON.stringify(views);
    for (const secret of [
      "Ximena", "Privacytest", "ximena.", "buyer.example", "+919876500011", "919876500011", "77 Hidden Lane", "Hidden", "411099",
      "Zebra Secret Scarf", s.ctx.token, sha256(s.ctx.token), s.ctx.email, "scrypt$", o.token, sha256(o.token), PASSWORD,
    ]) {
      expect(json, `leaked: ${secret}`).not.toContain(secret);
    }
    const keys = walkKeys(views);
    for (const k of FORBIDDEN_KEYS) expect(keys, `forbidden key: ${k}`).not.toContain(k);
    // And the audit-log names for the tenant are action names only.
    const [raw] = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, s.ctx.tenantId), eq(auditLogs.action, "order.placed")));
    expect(raw).toBeTruthy();
    expect(Object.keys(views.detail.recentActions[0]!).sort()).toEqual(["action", "at"]);
  });
});

describe("first platform admin script", () => {
  it("creates the admin once, prints a random password once, stores only a hash, refuses a duplicate", async () => {
    const lines: string[] = [];
    const email = `first-${Date.now()}@example.test`;
    const r = await createFirstPlatformAdmin(db, { PLATFORM_ADMIN_EMAIL: email }, (l) => lines.push(l));
    const printed = lines.join("\n");
    expect(printed).toContain(email);
    expect(printed).toContain(r.password);
    expect(r.password.length).toBeGreaterThanOrEqual(20);
    const [row] = await db.select().from(platformAdmins).where(eq(platformAdmins.email, email));
    expect(row!.role).toBe("platform_owner");
    expect(row!.passwordHash).not.toContain(r.password);
    // The generated password really works.
    await expect(platformSignIn(db, { email, password: r.password, ip: "10.0.0.1" }, roomy())).resolves.toBeTruthy();
    const second: string[] = [];
    await expect(createFirstPlatformAdmin(db, { PLATFORM_ADMIN_EMAIL: email }, (l) => second.push(l))).rejects.toThrow(/already exists/);
    expect(second.join("\n")).not.toContain(r.password);
    expect((await db.select().from(platformAdmins).where(eq(platformAdmins.email, email))).length).toBe(1);
  });

  it("needs PLATFORM_ADMIN_EMAIL and a valid address; never reads a password from the environment", async () => {
    await expect(createFirstPlatformAdmin(db, {}, () => undefined)).rejects.toThrow(/PLATFORM_ADMIN_EMAIL/);
    await expect(createFirstPlatformAdmin(db, { PLATFORM_ADMIN_EMAIL: "nope" }, () => undefined)).rejects.toThrow(/valid email/);
    const lines: string[] = [];
    const r = await createFirstPlatformAdmin(db, { PLATFORM_ADMIN_EMAIL: `env-${Date.now()}@example.test`, PLATFORM_ADMIN_PASSWORD: "Supplied-From-Env-123" } as never, (l) => lines.push(l));
    expect(r.password).not.toBe("Supplied-From-Env-123");
  });
});

describe("indexes used by the list", () => {
  it("exist for recent-order and recent-usage scans", async () => {
    const res = await db.execute(sql`select indexname from pg_indexes where indexname in ('orders_placed_at_idx','ai_usage_requested_at_idx')`);
    const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as { indexname: string }[];
    expect(rows.map((r) => r.indexname).sort()).toEqual(["ai_usage_requested_at_idx", "orders_placed_at_idx"]);
  });
});
