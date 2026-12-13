/**
 * Regression tests for the Phase A review and bug hunt (domain squatting, verification expiry, caps under
 * concurrency, redirect normalisation, sitemap exclusions, SSL-before-canonical, SEO field safety).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
// feeds.ts / load.ts are marked server-only; the marker throws outside the Next bundle.
vi.mock("server-only", () => ({}));
let db: Db;
vi.mock("@/server/db/client", () => ({ getDb: async () => db }));

import { auditLogs, products, seoMeta, storeDomains, storeRedirects, stores, variants, type Store } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import {
  CLAIM_EXPIRY_MS,
  addCustomDomain,
  canonicalOriginForStore,
  listDomains,
  resolvePublicHost,
  reverifyDueDomains,
  setPrimary,
  txtRecordName,
  txtRecordValue,
  verifyDomain,
  type DnsResolver,
} from "@/server/modules/domains";
import { allowedCanonicalHosts, createRedirect, findPublicRedirect, getPublicSeo, listSitemapEntries, upsertSeoMeta } from "@/server/modules/seo";
import { robotsResponse, sitemapResponse } from "@/components/storefront/feeds";
import { runWorkerTick } from "@/server/worker/tick";
import { freshDb, makeTenant } from "../helpers";

const saved = { ...process.env };
beforeAll(async () => {
  db = await freshDb();
  process.env.STORE_ROOT_DOMAIN = "shops.example.net";
  process.env.APP_URL = "https://app.example.net";
  process.env.STORE_DOMAIN_TARGET = "";
});
afterAll(() => {
  process.env = saved;
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label: string, status: "active" | "draft" = "draft") {
  const ctx = await makeTenant(db, label);
  const created = await createNativeStore(db, ctx, profile);
  if (status === "active") await db.update(stores).set({ status }).where(eq(stores.id, created.id));
  const [store] = await db.select().from(stores).where(eq(stores.id, created.id));
  return { ctx, store: store! };
}
type Ctx = Awaited<ReturnType<typeof setup>>["ctx"];

function fakeResolver(map: Record<string, string[][] | { code: string }>): DnsResolver & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async resolveTxt(name) {
      calls.push(name);
      const v = map[name];
      if (!v) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
      if (!Array.isArray(v)) throw Object.assign(new Error("dns failure"), { code: v.code });
      return v;
    },
  };
}
const proof = (d: { hostname: string; verificationToken: string }) => fakeResolver({ [txtRecordName(d.hostname)]: [[txtRecordValue(d.verificationToken)]] });
async function verified(ctx: Ctx, store: Store, hostname: string) {
  const d = await addCustomDomain(db, ctx, store.id, hostname);
  return (await verifyDomain(db, ctx, d.id, proof(d))).domain;
}
const age = (id: string, ms: number) => db.update(storeDomains).set({ createdAt: new Date(Date.now() - ms) }).where(eq(storeDomains.id, id));
const DAY = 24 * 60 * 60 * 1000;

describe("#1 domain squatting: only a VERIFIED row holds a hostname", () => {
  it("an unproven claim by tenant A never blocks the real owner B; B verifies; A can then never verify", async () => {
    const a = await setup("sqa");
    const b = await setup("sqb");
    const claimA = await addCustomDomain(db, a.ctx, a.store.id, "victim.example.org");
    const claimB = await addCustomDomain(db, b.ctx, b.store.id, "victim.example.org"); // used to be a conflict
    expect(claimB.verificationToken).not.toBe(claimA.verificationToken); // per-row token
    const okB = await verifyDomain(db, b.ctx, claimB.id, proof(claimB));
    expect(okB.outcome).toBe("verified");
    expect(await resolvePublicHost(db, "victim.example.org")).toMatchObject({ kind: "serve", store: { id: b.store.id } });
    // A's row stays unverified. A cannot verify, even if a record with A's token appeared, while B STILL proves the name
    // (both tokens are present in DNS here; if B's record were gone, B's stale claim would lapse instead: review-fixes-2).
    const both = fakeResolver({ [txtRecordName(claimA.hostname)]: [[txtRecordValue(claimA.verificationToken)], [txtRecordValue(claimB.verificationToken)]] });
    const err = await verifyDomain(db, a.ctx, claimA.id, both).catch((e) => e);
    expect(err).toMatchObject({ code: "conflict" });
    const blob = JSON.stringify([err.message, err.fieldErrors]);
    for (const secret of [b.ctx.tenantId, b.store.id, b.store.slug!, "Aurora"]) expect(blob).not.toContain(secret);
    const [rowA] = await db.select().from(storeDomains).where(eq(storeDomains.id, claimA.id));
    expect(rowA!.dnsStatus).not.toBe("verified");
    // The serving store never flips to A.
    expect(await resolvePublicHost(db, "victim.example.org")).toMatchObject({ kind: "serve", store: { id: b.store.id } });
    // When B lets go, A (with a real record) may verify.
    await db.delete(storeDomains).where(eq(storeDomains.id, claimB.id));
    const after = await verifyDomain(db, a.ctx, claimA.id, proof(claimA));
    expect(after.outcome).toBe("verified");
  });

  it("a hostname already VERIFIED elsewhere cannot be added by anyone else, with generic copy", async () => {
    const a = await setup("sqc");
    const b = await setup("sqd");
    await verified(a.ctx, a.store, "held.example.org");
    const err = await addCustomDomain(db, b.ctx, b.store.id, "HELD.example.org").catch((e) => e);
    expect(err).toMatchObject({ code: "conflict" });
    const blob = JSON.stringify([err.message, err.fieldErrors]);
    for (const secret of [a.ctx.tenantId, a.store.id, a.store.slug!, "Aurora"]) expect(blob).not.toContain(secret);
    expect(await db.select().from(storeDomains).where(eq(storeDomains.tenantId, b.ctx.tenantId))).toHaveLength(0);
  });

  it("the database allows one VERIFIED row per hostname but several claims", async () => {
    const a = await setup("sqe");
    const b = await setup("sqf");
    const ra = await addCustomDomain(db, a.ctx, a.store.id, "dbrule.example.org");
    const rb = await addCustomDomain(db, b.ctx, b.store.id, "dbrule.example.org");
    await db.update(storeDomains).set({ dnsStatus: "verified" }).where(eq(storeDomains.id, ra.id));
    await expect(db.update(storeDomains).set({ dnsStatus: "verified" }).where(eq(storeDomains.id, rb.id))).rejects.toThrow();
    // still one row per (store, hostname)
    await expect(db.insert(storeDomains).values({ tenantId: a.ctx.tenantId, storeId: a.store.id, hostname: "dbrule.example.org", verificationToken: "x" })).rejects.toThrow();
  });

  it("unverified rows older than 14 days are expired: listed as such, cannot verify, and 'add again' replaces them with a new token", async () => {
    const a = await setup("sqx");
    const b = await setup("sqy");
    const old = await addCustomDomain(db, a.ctx, a.store.id, "stale.example.org");
    await age(old.id, CLAIM_EXPIRY_MS + DAY);
    let list = await listDomains(db, a.ctx, a.store.id);
    expect(list.domains.find((d) => d.id === old.id)?.expired).toBe(true);
    await expect(verifyDomain(db, a.ctx, old.id, proof(old))).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("expired") });
    // another tenant is not blocked by it
    await expect(addCustomDomain(db, b.ctx, b.store.id, "stale.example.org")).resolves.toBeTruthy();
    // add again (same store) replaces the expired row
    const again = await addCustomDomain(db, a.ctx, a.store.id, "stale.example.org");
    expect(again.id).not.toBe(old.id);
    expect(again.verificationToken).not.toBe(old.verificationToken);
    list = await listDomains(db, a.ctx, a.store.id);
    expect(list.domains.filter((d) => d.hostname === "stale.example.org")).toHaveLength(1);
    expect(list.domains[0]!.expired).toBe(false);
    // a verified domain never expires
    const ok = await verified(a.ctx, a.store, "keeps.example.org");
    await age(ok.id, 400 * DAY);
    expect((await listDomains(db, a.ctx, a.store.id)).domains.find((d) => d.id === ok.id)?.expired).toBe(false);
  });
});

describe("#2 verification does not last forever", () => {
  // The re-check is global (every due verified domain), so these tests get a database of their own.
  beforeAll(async () => {
    db = await freshDb();
  });
  it("records last_verified_at, and reverifyDueDomains downgrades only after 3 consecutive missing checks", async () => {
    const { ctx, store } = await setup("rv");
    const d = await verified(ctx, store, "rv.example.org");
    expect(d.lastVerifiedAt).toBeInstanceOf(Date);
    await setPrimary(db, ctx, store.id, d.id);
    const t0 = Date.now();
    const gone = fakeResolver({});
    // not due yet (checked just now)
    expect((await reverifyDueDomains(db, gone, { now: new Date(t0 + 60_000) })).checked).toBe(0);
    const step = async (n: number) => reverifyDueDomains(db, gone, { now: new Date(t0 + n * 25 * 60 * 60 * 1000), limit: 50 });
    const r1 = await step(1);
    expect(r1).toMatchObject({ checked: 1, missing: 1, downgraded: 0 });
    let [row] = await db.select().from(storeDomains).where(eq(storeDomains.id, d.id));
    expect(row).toMatchObject({ dnsStatus: "verified", consecutiveFailures: 1 });
    expect((await step(2)).downgraded).toBe(0);
    // a successful check in between resets the streak
    const ok = proof(d);
    expect((await reverifyDueDomains(db, ok, { now: new Date(t0 + 3 * 25 * 60 * 60 * 1000) })).stillVerified).toBe(1);
    [row] = await db.select().from(storeDomains).where(eq(storeDomains.id, d.id));
    expect(row!.consecutiveFailures).toBe(0);
    await reverifyDueDomains(db, gone, { now: new Date(t0 + 4 * 25 * 60 * 60 * 1000) });
    await reverifyDueDomains(db, gone, { now: new Date(t0 + 5 * 25 * 60 * 60 * 1000) });
    const last = await reverifyDueDomains(db, gone, { now: new Date(t0 + 6 * 25 * 60 * 60 * 1000) });
    expect(last.downgraded).toBe(1);
    [row] = await db.select().from(storeDomains).where(eq(storeDomains.id, d.id));
    expect(row).toMatchObject({ dnsStatus: "pending", isPrimary: false, sslStatus: "not_started" });
    expect(await resolvePublicHost(db, "rv.example.org")).toBeNull();
    const [audit] = await db.select().from(auditLogs).where(and(eq(auditLogs.action, "domain.verification_lost"), eq(auditLogs.targetId, d.id)));
    expect(audit).toMatchObject({ actorType: "system" });
  });

  it("a DNS timeout never downgrades; the batch is bounded by limit and oldest-checked first", async () => {
    const { ctx, store } = await setup("rv2");
    const ds = [await verified(ctx, store, "a1.rv2.example.org"), await verified(ctx, store, "a2.rv2.example.org"), await verified(ctx, store, "a3.rv2.example.org")];
    const later = new Date(Date.now() + 2 * DAY);
    const dead = fakeResolver(Object.fromEntries(ds.map((d) => [txtRecordName(d.hostname), { code: "ETIMEOUT" }])));
    const r = await reverifyDueDomains(db, dead, { now: later, limit: 2 });
    expect(r).toMatchObject({ checked: 2, lookupFailed: 2, downgraded: 0 });
    expect(dead.calls).toHaveLength(2);
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(rows.every((x) => x.dnsStatus === "verified" && x.consecutiveFailures === 0)).toBe(true);
    // the one not yet checked in this window comes next
    const dead2 = fakeResolver(Object.fromEntries(ds.map((d) => [txtRecordName(d.hostname), { code: "ETIMEOUT" }])));
    expect((await reverifyDueDomains(db, dead2, { now: later, limit: 2 })).checked).toBe(1);
  });

  it("the worker tick runs the step only when a limit is given, and stops at the time budget", async () => {
    const { ctx, store } = await setup("rv3");
    const d = await verified(ctx, store, "tick.rv3.example.org");
    const later = new Date(Date.now() + 2 * DAY);
    const off = await runWorkerTick(db, { now: later });
    expect(off.reverifiedDomains).toBeNull();
    const resolver = proof(d);
    const on = await runWorkerTick(db, { now: later, reverifyDomainsLimit: 5, dnsResolver: resolver });
    expect(on.reverifiedDomains).toMatchObject({ checked: 1, stillVerified: 1 });
    expect(resolver.calls).toEqual([txtRecordName(d.hostname)]);
  });
});

describe("#5 setPrimary under concurrency", () => {
  it("two concurrent calls never surface a raw error; exactly one primary remains", async () => {
    const { ctx, store } = await setup("cp");
    const d1 = await verified(ctx, store, "cp1.example.org");
    const d2 = await verified(ctx, store, "cp2.example.org");
    const res = await Promise.allSettled([setPrimary(db, ctx, store.id, d1.id), setPrimary(db, ctx, store.id, d2.id), setPrimary(db, ctx, store.id, d1.id)]);
    for (const r of res) if (r.status === "rejected") expect(r.reason).toMatchObject({ name: "DomainError" });
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(rows.filter((r) => r.isPrimary)).toHaveLength(1);
  });
});

describe("#6 per-store caps hold under concurrency", () => {
  it("B1: 498 redirects + 6 concurrent creates -> exactly 2 succeed (500 total)", async () => {
    const { ctx, store } = await setup("b1");
    await db.insert(storeRedirects).values(Array.from({ length: 498 }, (_, i) => ({ tenantId: ctx.tenantId, storeId: store.id, fromPath: `/old-${i}`, toPath: "/shop" })));
    const res = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => createRedirect(db, ctx, store.id, { fromPath: `/new-${i}`, toPath: "/shop" })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(res.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason?.name === "DomainError")).toBe(true);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(storeRedirects).where(eq(storeRedirects.storeId, store.id));
    expect(n).toBe(500);
  });

  it("B2: 8 domains + 6 concurrent adds -> exactly 2 succeed (10 total)", async () => {
    const { ctx, store } = await setup("b2");
    await db.insert(storeDomains).values(Array.from({ length: 8 }, (_, i) => ({ tenantId: ctx.tenantId, storeId: store.id, hostname: `seed${i}.b2.example.org`, verificationToken: `t${i}` })));
    const res = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => addCustomDomain(db, ctx, store.id, `n${i}.b2.example.org`)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(res.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason?.code === "limit_reached")).toBe(true);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(n).toBe(10);
  });
});

describe("#7 redirects: one normaliser end to end", () => {
  it("B3: /a -> /b/?x=1 then /b -> /a is rejected as a loop", async () => {
    const { ctx, store } = await setup("b3");
    await createRedirect(db, ctx, store.id, { fromPath: "/a", toPath: "/b/?x=1" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/b", toPath: "/a" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.stringContaining("loop") } });
  });
  it("B4: /x -> /a//b is stored collapsed; /a/b -> /x is then a loop", async () => {
    const { ctx, store } = await setup("b4");
    const r = await createRedirect(db, ctx, store.id, { fromPath: "/x", toPath: "/a//b" });
    expect(r.toPath).toBe("/a/b");
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/a/b", toPath: "/x" })).rejects.toMatchObject({ code: "validation" });
  });
  it("case and encoded variants are the same path, for storing and for public lookup", async () => {
    const { ctx, store } = await setup("b4c");
    await createRedirect(db, ctx, store.id, { fromPath: "/Old%41/", toPath: "/New-Page" });
    expect(await findPublicRedirect(db, store, "/OLDA")).toEqual({ toPath: "/new-page", status: 301 });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/olda", toPath: "/z" })).rejects.toMatchObject({ code: "conflict" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/NEW-page", toPath: "/%4FldA" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.stringContaining("loop") } });
  });
});

describe("#8 B5: noindex exclusion is done in SQL", () => {
  it("5,200 noindex products never appear, whatever the row limits", async () => {
    const { ctx, store } = await setup("b5", "active");
    const n = 5200;
    const rows = Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), tenantId: ctx.tenantId, storeId: store.id, name: `N${i}`, slug: `n-${i}`, status: "active" as const, basePriceMinor: 100, currency: "INR", updatedAt: new Date(Date.now() - 600_000 + i * 10) }));
    for (let i = 0; i < rows.length; i += 1000) await db.insert(products).values(rows.slice(i, i + 1000));
    const vrows = rows.map((p, i) => ({ tenantId: ctx.tenantId, storeId: store.id, productId: p.id, sku: `B5-${i}`, title: "Default" }));
    for (let i = 0; i < vrows.length; i += 1000) await db.insert(variants).values(vrows.slice(i, i + 1000));
    const srows = rows.map((p) => ({ tenantId: ctx.tenantId, storeId: store.id, entityType: "product" as const, entityId: p.id, robots: "noindex" as const }));
    for (let i = 0; i < srows.length; i += 1000) await db.insert(seoMeta).values(srows.slice(i, i + 1000));
    // one indexable product
    const [vis] = await db.insert(products).values({ tenantId: ctx.tenantId, storeId: store.id, name: "Visible", slug: "visible", status: "active", basePriceMinor: 100, currency: "INR" }).returning();
    await db.insert(variants).values({ tenantId: ctx.tenantId, storeId: store.id, productId: vis!.id, sku: "B5-VIS", title: "Default" });
    const entries = (await listSitemapEntries(db, store, "https://x.example"))!;
    const locs = entries.map((e) => e.loc);
    expect(locs).toContain("https://x.example/products/visible");
    expect(locs.filter((l) => l.includes("/products/n-"))).toHaveLength(0);
  }, 120_000);
});

describe("#11 SSL before canonical", () => {
  it("until the certificate is active the canonical origin, redirects and sitemap stay on the platform address", async () => {
    const { ctx, store } = await setup("ssl", "active");
    const d = await verified(ctx, store, "www.ssl-example.org");
    await setPrimary(db, ctx, store.id, d.id);
    const platform = `https://${store.slug}.shops.example.net`;
    expect(await canonicalOriginForStore(db, store)).toBe(platform);
    // Requested directly, the verified domain is still served (no redirect to itself or away).
    expect(await resolvePublicHost(db, "www.ssl-example.org")).toMatchObject({ kind: "serve" });
    // The unregistered sibling goes to the platform address, not to an address without a certificate.
    expect(await resolvePublicHost(db, "ssl-example.org")).toEqual({ kind: "redirect", origin: platform });
    const listing = await listDomains(db, ctx, store.id);
    expect(listing.platformIsPrimary).toBe(true);
    expect(listing.primaryWaitingForCertificate).toBe(true);
    const sm = await sitemapResponse(store, new Request("https://evil.example/sitemap.xml"), "");
    expect(await sm.text()).toContain(platform);
    // Certificate confirmed -> custom address leads.
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, d.id));
    expect(await canonicalOriginForStore(db, store)).toBe("https://www.ssl-example.org");
    expect(await resolvePublicHost(db, "ssl-example.org")).toEqual({ kind: "redirect", origin: "https://www.ssl-example.org" });
    expect((await listDomains(db, ctx, store.id)).platformIsPrimary).toBe(false);
  });
});

describe("#3 sitemap and robots never use the request origin", () => {
  it("a hostile Host / URL changes nothing; with no canonical base the sitemap is 404 and robots omits the Sitemap line", async () => {
    const { store } = await setup("feed", "active");
    const hostile = new Request("https://evil.example/sitemap.xml", { headers: { host: "evil.example" } });
    const sm = await sitemapResponse(store, hostile, "");
    const body = await sm.text();
    expect(body).not.toContain("evil.example");
    expect(body).toContain(`https://${store.slug}.shops.example.net/`);
    expect(sm.headers.get("vary")).toMatch(/host/i);
    const rb = await robotsResponse(store, hostile, "");
    expect(await rb.text()).not.toContain("evil.example");
    // No canonical base at all (host mode and APP_URL unset): 404 / no Sitemap line, never a guess from the request.
    const keep = { root: process.env.STORE_ROOT_DOMAIN, app: process.env.APP_URL };
    process.env.STORE_ROOT_DOMAIN = "";
    process.env.APP_URL = "";
    try {
      expect((await sitemapResponse(store, hostile, "")).status).toBe(404);
      const robots = await (await robotsResponse(store, hostile, "")).text();
      expect(robots).not.toContain("evil.example");
      expect(robots).not.toContain("Sitemap:");
    } finally {
      process.env.STORE_ROOT_DOMAIN = keep.root;
      process.env.APP_URL = keep.app;
    }
  });
});

describe("#12 SEO field safety", () => {
  const base = { entityType: "home" as const, metaTitle: "", metaDescription: "", robots: "index" as const, ogTitle: "", ogDescription: "" };
  it("(a) the app host is only acceptable under the store's own /s/<slug> path", async () => {
    const { ctx, store } = await setup("cano");
    const other = await setup("cano2");
    const own = `https://app.example.net/s/${store.slug}/products/x`;
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, canonicalUrl: own })).resolves.toMatchObject({ canonicalUrl: own });
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, canonicalUrl: "https://app.example.net/login" })).rejects.toMatchObject({ code: "validation", fieldErrors: { canonicalUrl: expect.any(String) } });
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, canonicalUrl: `https://app.example.net/s/${other.store.slug}` })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, canonicalUrl: `https://app.example.net/s/${store.slug}evil` })).rejects.toMatchObject({ code: "validation" });
    // A stale row pointing at an app path is not emitted publicly.
    await db.update(seoMeta).set({ canonicalUrl: "https://app.example.net/app/stores" }).where(and(eq(seoMeta.storeId, store.id), eq(seoMeta.entityType, "home")));
    expect((await getPublicSeo(db, store, { kind: "home" }))?.canonicalUrl).toBeNull();
    const policy = await allowedCanonicalHosts(db, store);
    expect(policy.allows(new URL(`https://${store.slug}.shops.example.net/anything`))).toBe(true);
  });
  it("(b) hidden direction and zero-width characters are rejected", async () => {
    const { ctx, store } = await setup("bidi");
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, metaTitle: "Safe‮title" })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, ogDescription: "zero​width" })).rejects.toMatchObject({ code: "validation" });
  });
  it("(c) the social image must be https on a public host", async () => {
    const { ctx, store } = await setup("og");
    for (const bad of ["http://cdn.example.com/a.png", "https://localhost/a.png", "https://127.0.0.1/a.png", "https://10.0.0.5/a.png", "https://[::1]/a.png", "https://intranet/a.png", "https://foo.internal/a.png", "javascript:alert(1)", "https://u:p@cdn.example.com/a.png"]) {
      await expect(upsertSeoMeta(db, ctx, store.id, { ...base, ogImageUrl: bad }), bad).rejects.toMatchObject({ code: "validation", fieldErrors: { ogImageUrl: expect.any(String) } });
    }
    await expect(upsertSeoMeta(db, ctx, store.id, { ...base, ogImageUrl: "https://cdn.example.com/a.png" })).resolves.toMatchObject({ ogImageUrl: "https://cdn.example.com/a.png" });
  });
  it("(d) the database itself refuses bad entity types, robots values and over-long social text", async () => {
    const { ctx, store } = await setup("chk");
    const v = { tenantId: ctx.tenantId, storeId: store.id };
    await expect(db.execute(sql`insert into seo_meta (tenant_id, store_id, entity_type) values (${v.tenantId}, ${v.storeId}, 'bogus')`)).rejects.toThrow();
    await expect(db.execute(sql`insert into seo_meta (tenant_id, store_id, entity_type, robots) values (${v.tenantId}, ${v.storeId}, 'home', 'maybe')`)).rejects.toThrow();
    await expect(db.execute(sql`insert into seo_meta (tenant_id, store_id, entity_type, og_title) values (${v.tenantId}, ${v.storeId}, 'home', ${"x".repeat(71)})`)).rejects.toThrow();
    await expect(db.execute(sql`insert into seo_meta (tenant_id, store_id, entity_type, og_description) values (${v.tenantId}, ${v.storeId}, 'home', ${"x".repeat(171)})`)).rejects.toThrow();
  });
});

describe("#13 trailing dot in the host", () => {
  it("example.org. resolves like example.org", async () => {
    const { ctx, store } = await setup("dot");
    await verified(ctx, store, "dot.example.org");
    expect(await resolvePublicHost(db, "dot.example.org.")).toMatchObject({ kind: "serve", hostname: "dot.example.org" });
    expect(await resolvePublicHost(db, "DOT.Example.org.")).toMatchObject({ kind: "serve" });
    expect(await resolvePublicHost(db, ".")).toBeNull();
  });
});

describe("#10 international names need an explicit acknowledgment (and are not blocked)", () => {
  it("whole-script Cyrillic is accepted only with the acknowledgment; ASCII never needs it", async () => {
    const { ctx, store } = await setup("idn");
    const err = await addCustomDomain(db, ctx, store.id, "xn--80ak6aa92e.com").catch((e) => e);
    expect(err).toMatchObject({ code: "validation", fieldErrors: { acknowledgeIdn: expect.stringContaining("аррӏе.com") } });
    expect(err.fieldErrors.acknowledgeIdn).toContain("xn--80ak6aa92e.com");
    expect(await db.select().from(storeDomains).where(eq(storeDomains.storeId, store.id))).toHaveLength(0);
    const d = await addCustomDomain(db, ctx, store.id, "аррӏе.com", { acknowledgeIdn: true });
    expect(d.hostname).toBe("xn--80ak6aa92e.com");
    await expect(addCustomDomain(db, ctx, store.id, "plain.example.org")).resolves.toBeTruthy();
  });
});
