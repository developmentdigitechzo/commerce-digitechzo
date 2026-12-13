import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, seoMeta, storeDomains, storePages, storeRedirects, stores, tenants, type Role, type Store } from "@/server/db/schema";
import { createNativeStore, getPublicStoreBySlug, publishStore, unpublishStore } from "@/server/modules/stores";
import { createCategory, createProduct, createVariant } from "@/server/modules/catalogue";
import { connectCustomStore } from "@/server/modules/integrations";
import { updateStorePage } from "@/server/modules/storefront-admin";
import {
  addCustomDomain,
  canonicalOriginForStore,
  getDomainInstructions,
  listDomains,
  removeDomain,
  resolvePublicHost,
  setPrimary,
  verifyDomain,
  verifyLimiter,
  txtRecordName,
  txtRecordValue,
  type DnsResolver,
} from "@/server/modules/domains";
import {
  createRedirect,
  deleteRedirect,
  findPublicRedirect,
  getPublicSeo,
  getSeoMeta,
  listRedirects,
  listSeoStatus,
  listSitemapEntries,
  upsertSeoMeta,
  MAX_SITEMAP_URLS,
} from "@/server/modules/seo";
import { products, variants } from "@/server/db/schema";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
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
async function setup(label = "ga") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  return { ctx, store };
}
type Ctx = Awaited<ReturnType<typeof setup>>["ctx"];
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const setStatus = (id: string, status: "active" | "draft" | "paused") => db.update(stores).set({ status }).where(eq(stores.id, id));

/** Fake resolver: returns canned TXT records by record name, or throws a DNS-style error. */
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

async function sellable(ctx: Ctx, store: Store, name: string, over: { price?: number; categoryId?: string | null; status?: "active" | "draft" } = {}) {
  const p = await createProduct(db, ctx, store.id, { name, basePriceMinor: over.price ?? 49900, status: over.status ?? "active", categoryId: over.categoryId ?? null });
  const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: `${name.replace(/\W/g, "").toUpperCase()}-1`, title: "Default", initialStock: 5, trackStock: true });
  return { p, variant };
}

async function verified(ctx: Ctx, store: Store, hostname: string) {
  const d = await addCustomDomain(db, ctx, store.id, hostname);
  const r = await verifyDomain(db, ctx, d.id, fakeResolver({ [txtRecordName(d.hostname)]: [[txtRecordValue(d.verificationToken)]] }));
  return r.domain;
}

describe("custom domains: adding and permissions", () => {
  it("adds a normalised custom domain with a random token and unknown statuses", async () => {
    const { ctx, store } = await setup("add");
    const d = await addCustomDomain(db, ctx, store.id, "Shop.Add-Example.com");
    expect(d).toMatchObject({ hostname: "shop.add-example.com", kind: "custom", dnsStatus: "not_checked", sslStatus: "not_started", isPrimary: false, tenantId: ctx.tenantId, storeId: store.id });
    expect(d.verificationToken.length).toBeGreaterThanOrEqual(20);
    const d2 = await addCustomDomain(db, ctx, store.id, "other.add-example.com");
    expect(d2.verificationToken).not.toBe(d.verificationToken);
    const list = await listDomains(db, ctx, store.id);
    expect(list.domains.map((x) => x.hostname)).toEqual(["shop.add-example.com", "other.add-example.com"]);
    expect(list.platformIsPrimary).toBe(true);
    expect(list.platformHost).toBe(`${store.slug}.shops.example.net`);
  });

  it("rejects platform root, platform subdomains, app host, IPs, localhost and junk", async () => {
    const { ctx, store } = await setup("rej");
    for (const bad of ["shops.example.net", "x.shops.example.net", "app.example.net", "127.0.0.1", "localhost", "https://a.com", "a.com/x", "single", ""]) {
      await expect(addCustomDomain(db, ctx, store.id, bad), bad).rejects.toMatchObject({ code: "validation" });
    }
  });

  it("only owner and admin may add, verify, remove or set primary; manager can read the list", async () => {
    const { ctx, store } = await setup("perm");
    const d = await addCustomDomain(db, ctx, store.id, "perm.example.org");
    for (const role of ["manager", "staff", "analyst"] as Role[]) {
      const c = asRole(ctx, role);
      await expect(addCustomDomain(db, c, store.id, "x.example.org")).rejects.toMatchObject({ code: "forbidden" });
      await expect(verifyDomain(db, c, d.id, fakeResolver({}))).rejects.toMatchObject({ code: "forbidden" });
      await expect(removeDomain(db, c, d.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(setPrimary(db, c, store.id, "platform")).rejects.toMatchObject({ code: "forbidden" });
    }
    await expect(listDomains(db, asRole(ctx, "manager"), store.id)).resolves.toBeTruthy();
    await expect(listDomains(db, asRole(ctx, "staff"), store.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(addCustomDomain(db, asRole(ctx, "admin"), store.id, "adm.example.org")).resolves.toBeTruthy();
  });

  it("a hostname VERIFIED elsewhere is a conflict that leaks nothing; same-store duplicates are named; case-insensitive", async () => {
    const a = await setup("dupa");
    const b = await setup("dupb");
    await verified(a.ctx, a.store, "shared.example.org");
    const err = await addCustomDomain(db, b.ctx, b.store.id, "SHARED.example.org").catch((e) => e);
    expect(err).toMatchObject({ code: "conflict" });
    const blob = JSON.stringify([err.message, err.fieldErrors]);
    expect(blob).not.toContain(a.ctx.tenantId);
    expect(blob).not.toContain(a.store.id);
    expect(blob).not.toContain(a.store.slug!);
    expect(blob).not.toContain("Aurora");
    // B has no row for it.
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.tenantId, b.ctx.tenantId));
    expect(rows).toHaveLength(0);
    await expect(addCustomDomain(db, a.ctx, a.store.id, "shared.example.org")).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("already on your list") });
  });

  it("stores must be native and owned: connected store and another tenant's store read as unavailable / not found", async () => {
    const a = await setup("own");
    const b = await setup("own2");
    await expect(addCustomDomain(db, b.ctx, a.store.id, "steal.example.org")).rejects.toMatchObject({ code: "not_found" });
    const { store: connected } = await connectCustomStore(db, a.ctx, { name: "Site", websiteUrl: "https://site.example.org" });
    await expect(addCustomDomain(db, a.ctx, connected.id, "conn.example.org")).rejects.toMatchObject({ code: "validation" });
  });

  it("enforces the technical safety bound per store", async () => {
    const { ctx, store } = await setup("cap");
    for (let i = 0; i < 10; i++) await addCustomDomain(db, ctx, store.id, `d${i}.cap-example.org`);
    await expect(addCustomDomain(db, ctx, store.id, "d11.cap-example.org")).rejects.toMatchObject({ code: "limit_reached" });
  });
});

describe("custom domains: cross-tenant isolation", () => {
  it("another tenant cannot list, read instructions for, verify, remove or make primary", async () => {
    const a = await setup("isoa");
    const b = await setup("isob");
    const d = await verified(a.ctx, a.store, "iso.example.org");
    await expect(listDomains(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(getDomainInstructions(db, b.ctx, d.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(verifyDomain(db, b.ctx, d.id, fakeResolver({}))).rejects.toMatchObject({ code: "not_found" });
    await expect(removeDomain(db, b.ctx, d.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(setPrimary(db, b.ctx, b.store.id, d.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(setPrimary(db, b.ctx, a.store.id, d.id)).rejects.toMatchObject({ code: "not_found" });
    const [still] = await db.select().from(storeDomains).where(eq(storeDomains.id, d.id));
    expect(still).toMatchObject({ dnsStatus: "verified", isPrimary: false });
  });

  it("the composite store foreign key rejects a domain whose tenant does not own the store", async () => {
    const a = await setup("fka");
    const b = await setup("fkb");
    await expect(
      db.insert(storeDomains).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, hostname: "fk.example.org", verificationToken: "t" }),
    ).rejects.toThrow();
  });
});

describe("DNS verification with a fake resolver", () => {
  it("verifies only when the TXT value equals this domain's own token", async () => {
    // This scenario makes more checks than the per-store burst allows; the limiter itself is tested below.
    const spy = vi.spyOn(verifyLimiter, "takeAsync").mockResolvedValue(true);
    const { ctx, store } = await setup("ver");
    const d = await addCustomDomain(db, ctx, store.id, "ver.example.org");
    const rec = txtRecordName(d.hostname);
    expect(rec).toBe("_digitechzo-verify.ver.example.org");

    // No record at all: pending, not verified.
    let r = await verifyDomain(db, ctx, d.id, fakeResolver({}));
    expect(r.outcome).toBe("not_found");
    expect(r.domain).toMatchObject({ dnsStatus: "pending", sslStatus: "not_started" });
    expect(r.domain.lastCheckedAt).toBeInstanceOf(Date);

    // Unrelated TXT records: still not found.
    r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: [["v=spf1 -all"]] }));
    expect(r.outcome).toBe("not_found");

    // A DigiTechzo-style record with the WRONG token: failed.
    r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: [["digitechzo-verify=not-the-token"]] }));
    expect(r.outcome).toBe("mismatch");
    expect(r.domain.dnsStatus).toBe("failed");

    // Another domain's valid token does not verify this one.
    const other = await addCustomDomain(db, ctx, store.id, "other-ver.example.org");
    r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: [[txtRecordValue(other.verificationToken)]] }));
    expect(r.domain.dnsStatus).toBe("failed");
    // A token that merely contains the right one is not equal to it.
    r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: [[`${txtRecordValue(d.verificationToken)}-extra`]] }));
    expect(r.domain.dnsStatus).toBe("failed");
    // A record published at the wrong name is never consulted.
    const res = fakeResolver({ [`_digitechzo-verify.other.example.org`]: [[txtRecordValue(d.verificationToken)]] });
    r = await verifyDomain(db, ctx, d.id, res);
    expect(res.calls).toEqual([rec]);
    expect(r.domain.dnsStatus).toBe("pending");

    // Correct token, split across TXT chunks as real DNS may do.
    const v = txtRecordValue(d.verificationToken);
    r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: [["other"], [v.slice(0, 12), v.slice(12)]] }));
    expect(r.outcome).toBe("verified");
    expect(r.domain).toMatchObject({ dnsStatus: "verified", lastError: null });
    spy.mockRestore();
  });

  it("SSL is never marked active and the copy says it is not verified", async () => {
    const { ctx, store } = await setup("ssl");
    const d = await verified(ctx, store, "ssl.example.org");
    expect(d.dnsStatus).toBe("verified");
    expect(d.sslStatus).toBe("unknown");
    expect(d.sslStatus).not.toBe("active");
    const r = await verifyDomain(db, ctx, d.id, fakeResolver({ [txtRecordName(d.hostname)]: [[txtRecordValue(d.verificationToken)]] }));
    expect(r.message).toContain("SSL is issued by the hosting provider; not verified yet");
    expect(r.domain.sslStatus).toBe("unknown");
  });

  it("a DNS timeout or server failure changes nothing and is not reported as a mismatch", async () => {
    const { ctx, store } = await setup("tmo");
    const d = await addCustomDomain(db, ctx, store.id, "tmo.example.org");
    const rec = txtRecordName(d.hostname);
    const r = await verifyDomain(db, ctx, d.id, fakeResolver({ [rec]: { code: "ETIMEOUT" } }));
    expect(r.outcome).toBe("lookup_failed");
    expect(r.domain.dnsStatus).toBe("not_checked");
    expect(r.domain.lastError).toBeTruthy();
    // A verified domain stays verified through a transient failure.
    const v = await verified(ctx, store, "tmo2.example.org");
    const r2 = await verifyDomain(db, ctx, v.id, fakeResolver({ [txtRecordName(v.hostname)]: { code: "ESERVFAIL" } }));
    expect(r2.domain.dnsStatus).toBe("verified");
  });

  it("re-checking a verified domain whose record vanished downgrades it and drops primary (on the third miss in a row; review-fixes-2 RV2-02)", async () => {
    const { ctx, store } = await setup("down");
    const d = await verified(ctx, store, "down.example.org");
    await setPrimary(db, ctx, store.id, d.id);
    await db.update(storeDomains).set({ consecutiveFailures: 2 }).where(eq(storeDomains.id, d.id));
    const r = await verifyDomain(db, ctx, d.id, fakeResolver({}));
    expect(r.domain).toMatchObject({ dnsStatus: "pending", isPrimary: false, sslStatus: "not_started" });
    expect(await resolvePublicHost(db, d.hostname)).toBeNull();
  });

  it("rate-limits checks per store", async () => {
    const { ctx, store } = await setup("rl");
    const d = await addCustomDomain(db, ctx, store.id, "rl.example.org");
    // 5 in the burst, the 6th is refused without touching DNS.
    const res = fakeResolver({});
    for (let i = 0; i < 5; i++) await verifyDomain(db, ctx, d.id, res);
    await expect(verifyDomain(db, ctx, d.id, res)).rejects.toMatchObject({ code: "rate_limited" });
    expect(res.calls).toHaveLength(5);
    // Another store has its own bucket.
    const other = await setup("rl2");
    const od = await addCustomDomain(db, other.ctx, other.store.id, "rl2.example.org");
    await expect(verifyDomain(db, other.ctx, od.id, fakeResolver({}))).resolves.toBeTruthy();
    void verifyLimiter;
  });

  it("audits additions, checks and removals without secrets", async () => {
    const { ctx, store } = await setup("aud");
    const d = await addCustomDomain(db, ctx, store.id, "aud.example.org");
    await verifyDomain(db, ctx, d.id, fakeResolver({}));
    await removeDomain(db, ctx, d.id);
    const rows = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.storeId, store.id)));
    const actionsSeen = rows.map((r) => r.action);
    expect(actionsSeen).toEqual(expect.arrayContaining(["domain.added", "domain.checked", "domain.removed"]));
    expect(JSON.stringify(rows.map((r) => r.summary))).not.toContain(d.verificationToken);
  });
});

describe("domain instructions", () => {
  it("says 'not configured' honestly when STORE_DOMAIN_TARGET is missing, and never hardcodes a target", async () => {
    const { ctx, store } = await setup("ins");
    const d = await addCustomDomain(db, ctx, store.id, "ins.example.org");
    process.env.STORE_DOMAIN_TARGET = "";
    const ins = await getDomainInstructions(db, ctx, d.id);
    expect(ins.ownership).toEqual({ type: "TXT", name: "_digitechzo-verify.ins.example.org", value: `digitechzo-verify=${d.verificationToken}` });
    expect(ins.routing.configured).toBe(false);
    expect(ins.routing.note).toMatch(/Not configured/);
    expect(ins.sslNote).toContain("not verified yet");
  });
  it("uses a CNAME for a hostname target and A / AAAA for IPs, all from the environment", async () => {
    const { ctx, store } = await setup("ins2");
    const d = await addCustomDomain(db, ctx, store.id, "ins2.example.org");
    process.env.STORE_DOMAIN_TARGET = "Edge.Hosting.Test.net.";
    let ins = await getDomainInstructions(db, ctx, d.id);
    expect(ins.routing).toMatchObject({ configured: true, record: { type: "CNAME", name: "ins2.example.org", value: "edge.hosting.test.net" } });
    process.env.STORE_DOMAIN_TARGET = "203.0.113.7";
    ins = await getDomainInstructions(db, ctx, d.id);
    expect(ins.routing).toMatchObject({ configured: true, record: { type: "A", value: "203.0.113.7" } });
    process.env.STORE_DOMAIN_TARGET = "not a valid target!";
    ins = await getDomainInstructions(db, ctx, d.id);
    expect(ins.routing.configured).toBe(false);
    process.env.STORE_DOMAIN_TARGET = "";
  });
});

describe("primary domain and public host resolution", () => {
  it("only a VERIFIED domain can be primary; platform is the default; one primary per store", async () => {
    const { ctx, store } = await setup("prim");
    const d1 = await addCustomDomain(db, ctx, store.id, "prim1.example.org");
    await expect(setPrimary(db, ctx, store.id, d1.id)).rejects.toMatchObject({ code: "validation" });
    const v1 = await verified(ctx, store, "prim2.example.org");
    const v2 = await verified(ctx, store, "prim3.example.org");
    await setPrimary(db, ctx, store.id, v1.id);
    await setPrimary(db, ctx, store.id, v2.id);
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(rows.filter((r) => r.isPrimary).map((r) => r.hostname)).toEqual(["prim3.example.org"]);
    // Chosen as main, but the platform address leads until its certificate is confirmed.
    expect((await listDomains(db, ctx, store.id)).platformIsPrimary).toBe(true);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, v2.id));
    expect((await listDomains(db, ctx, store.id)).platformIsPrimary).toBe(false);
    await setPrimary(db, ctx, store.id, "platform");
    expect((await listDomains(db, ctx, store.id)).platformIsPrimary).toBe(true);
    // The database itself refuses two primaries.
    await expect(db.update(storeDomains).set({ isPrimary: true }).where(eq(storeDomains.storeId, store.id))).rejects.toThrow();
  });

  it("an unverified domain never resolves publicly; a verified one resolves to its own store", async () => {
    const a = await setup("pub");
    const b = await setup("pub2");
    const d = await addCustomDomain(db, a.ctx, a.store.id, "www.pub-example.org");
    expect(await resolvePublicHost(db, "www.pub-example.org")).toBeNull();
    // pending / failed stay unresolved too
    await verifyDomain(db, a.ctx, d.id, fakeResolver({}));
    expect(await resolvePublicHost(db, "www.pub-example.org")).toBeNull();
    await verifyDomain(db, a.ctx, d.id, fakeResolver({ [txtRecordName(d.hostname)]: [["digitechzo-verify=wrong"]] }));
    expect(await resolvePublicHost(db, "www.pub-example.org")).toBeNull();
    await verifyDomain(db, a.ctx, d.id, fakeResolver({ [txtRecordName(d.hostname)]: [[txtRecordValue(d.verificationToken)]] }));
    const hit = await resolvePublicHost(db, "WWW.pub-example.org");
    expect(hit).toMatchObject({ kind: "serve", hostname: "www.pub-example.org" });
    expect(hit?.kind === "serve" && hit.store.id).toBe(a.store.id);
    expect(hit?.kind === "serve" && hit.store.tenantId).toBe(a.ctx.tenantId);
    // another tenant's store is never returned for it
    expect(hit?.kind === "serve" && hit.store.id).not.toBe(b.store.id);
    // unknown host
    expect(await resolvePublicHost(db, "nobody.example.org")).toBeNull();
    expect(await resolvePublicHost(db, "")).toBeNull();
  });

  it("www / non-www: a variant redirects to the canonical (primary) host; unregistered siblings redirect to the verified one", async () => {
    const { ctx, store } = await setup("www");
    const apex = await verified(ctx, store, "wwwtest.example.org");
    // sibling not registered, apex verified without primary -> redirect to apex
    // ... and with no confirmed certificate it goes to the platform address instead.
    expect(await resolvePublicHost(db, "www.wwwtest.example.org")).toEqual({ kind: "redirect", origin: `https://${store.slug}.shops.example.net` });
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, apex.id));
    expect(await resolvePublicHost(db, "www.wwwtest.example.org")).toEqual({ kind: "redirect", origin: "https://wwwtest.example.org" });
    const www = await verified(ctx, store, "www.wwwtest.example.org");
    // both verified, no primary: each serves itself
    expect(await resolvePublicHost(db, "www.wwwtest.example.org")).toMatchObject({ kind: "serve" });
    await setPrimary(db, ctx, store.id, www.id);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, www.id));
    expect(await resolvePublicHost(db, "wwwtest.example.org")).toEqual({ kind: "redirect", origin: "https://www.wwwtest.example.org" });
    expect(await resolvePublicHost(db, "www.wwwtest.example.org")).toMatchObject({ kind: "serve" });
    expect(await canonicalOriginForStore(db, store)).toBe("https://www.wwwtest.example.org");
    await setPrimary(db, ctx, store.id, apex.id);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, apex.id));
    expect(await resolvePublicHost(db, "www.wwwtest.example.org")).toEqual({ kind: "redirect", origin: "https://wwwtest.example.org" });
    // removing the primary falls back to the platform address
    await removeDomain(db, ctx, apex.id);
    expect(await canonicalOriginForStore(db, store)).toBe(`https://${store.slug}.shops.example.net`);
  });

  it("a suspended tenant's domain does not resolve", async () => {
    const { ctx, store } = await setup("susp");
    await verified(ctx, store, "susp.example.org");
    await db.update(tenants).set({ status: "suspended" }).where(eq(tenants.id, ctx.tenantId));
    expect(await resolvePublicHost(db, "susp.example.org")).toBeNull();
    await db.update(tenants).set({ status: "active" }).where(eq(tenants.id, ctx.tenantId));
    expect(await resolvePublicHost(db, "susp.example.org")).toMatchObject({ kind: "serve" });
  });

  it("removing a domain stops resolution", async () => {
    const { ctx, store } = await setup("rm");
    const d = await verified(ctx, store, "rm.example.org");
    await removeDomain(db, ctx, d.id);
    expect(await resolvePublicHost(db, "rm.example.org")).toBeNull();
    await expect(removeDomain(db, ctx, d.id)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("publish and unpublish (existing store status machine)", () => {
  it("unpublish moves an active store to paused; the sitemap disappears; draft stores cannot be unpublished", async () => {
    const { ctx, store } = await setup("unp");
    await expect(unpublishStore(db, ctx, store.id)).rejects.toMatchObject({ code: "invalid_transition" });
    await setStatus(store.id, "active");
    const [active] = await db.select().from(stores).where(eq(stores.id, store.id));
    expect(await listSitemapEntries(db, active!, "https://x.example")).not.toBeNull();
    const paused = await unpublishStore(db, ctx, store.id);
    expect(paused.status).toBe("paused");
    // The public resolver still finds the store row but it is not active: every public page reads "not open".
    const pub = await getPublicStoreBySlug(db, store.slug!);
    expect(pub?.status).toBe("paused");
    expect(await listSitemapEntries(db, paused, "https://x.example")).toBeNull();
    const acts = (await db.select().from(auditLogs).where(eq(auditLogs.storeId, store.id))).map((r) => r.action);
    expect(acts).toContain("store.unpublished");
    // Publishing again keeps the existing checklist rules (this store has no products yet).
    await expect(publishStore(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
  });
  it("needs store.publish and cannot touch another tenant's store", async () => {
    const a = await setup("unpa");
    const b = await setup("unpb");
    await setStatus(a.store.id, "active");
    await expect(unpublishStore(db, asRole(a.ctx, "manager"), a.store.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(unpublishStore(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    const [still] = await db.select().from(stores).where(eq(stores.id, a.store.id));
    expect(still!.status).toBe("active");
  });
});

describe("SEO metadata", () => {
  it("upserts one row per entity (home twice is one row) and reads it back", async () => {
    const { ctx, store } = await setup("seo");
    const base = { entityType: "home" as const, metaTitle: "Aurora Goods", metaDescription: "Handmade things", robots: "index" as const, ogTitle: "", ogDescription: "" };
    const a = await upsertSeoMeta(db, ctx, store.id, base);
    const b = await upsertSeoMeta(db, ctx, store.id, { ...base, metaTitle: "Aurora Goods 2" });
    expect(b.id).toBe(a.id);
    const rows = await db.select().from(seoMeta).where(eq(seoMeta.storeId, store.id));
    expect(rows).toHaveLength(1);
    expect((await getSeoMeta(db, ctx, store.id, "home", null))?.metaTitle).toBe("Aurora Goods 2");
    expect(await getSeoMeta(db, ctx, store.id, "product", "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("validates lengths, robots, URLs and entity ownership", async () => {
    const a = await setup("seov");
    const b = await setup("seov2");
    const mine = await sellable(a.ctx, a.store, "Scarf");
    const theirs = await sellable(b.ctx, b.store, "Shawl");
    const ok = { entityType: "product" as const, entityId: mine.p.id, metaTitle: "T", metaDescription: "D", robots: "index" as const, ogTitle: "", ogDescription: "" };
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, metaTitle: "x".repeat(71) })).rejects.toMatchObject({ code: "validation", fieldErrors: { metaTitle: expect.any(String) } });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, metaDescription: "x".repeat(171) })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, metaTitle: "x".repeat(70), metaDescription: "y".repeat(170) })).resolves.toBeTruthy();
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, robots: "maybe" as never })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, metaTitle: "bad\u0000title" })).rejects.toMatchObject({ code: "validation" });
    // other tenant's product id, missing id, home with id, blog post
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, entityId: theirs.p.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, entityId: null })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, entityType: "home", entityId: mine.p.id })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, entityType: "blog_post", entityId: mine.p.id })).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("not available") });
    // another store of the SAME tenant is not this store's product either
    const second = await createNativeStore(db, a.ctx, { ...profile, name: "Second Shop" });
    await expect(upsertSeoMeta(db, a.ctx, second.id, ok)).rejects.toMatchObject({ code: "not_found" });
    // og image must be https; canonical must be https and an allowed host
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, ogImageUrl: "http://img.example.org/a.png" })).rejects.toMatchObject({ code: "validation", fieldErrors: { ogImageUrl: expect.any(String) } });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, ogImageUrl: "javascript:alert(1)" })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...ok, ogImageUrl: "https://img.example.org/a.png" })).resolves.toMatchObject({ ogImageUrl: "https://img.example.org/a.png" });
  });

  it("canonical must be https and on the store's own host or a VERIFIED domain of that store", async () => {
    const a = await setup("can");
    const b = await setup("can2");
    const base = { entityType: "home" as const, metaTitle: "", metaDescription: "", robots: "index" as const, ogTitle: "", ogDescription: "" };
    const own = `https://${a.store.slug}.shops.example.net/`;
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: own })).resolves.toMatchObject({ canonicalUrl: own });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: `http://${a.store.slug}.shops.example.net/` })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "https://evil.example.com/" })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "https://user:pw@app.example.net/" })).rejects.toMatchObject({ code: "validation" });
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "not a url" })).rejects.toMatchObject({ code: "validation" });
    // unverified custom domain: rejected. verified: accepted. another tenant's verified domain: rejected.
    const d = await addCustomDomain(db, a.ctx, a.store.id, "can.example.org");
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "https://can.example.org/" })).rejects.toMatchObject({ code: "validation" });
    await verifyDomain(db, a.ctx, d.id, fakeResolver({ [txtRecordName(d.hostname)]: [[txtRecordValue(d.verificationToken)]] }));
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "https://can.example.org/" })).resolves.toBeTruthy();
    const bd = await verified(b.ctx, b.store, "can-b.example.org");
    void bd;
    await expect(upsertSeoMeta(db, a.ctx, a.store.id, { ...base, canonicalUrl: "https://can-b.example.org/" })).rejects.toMatchObject({ code: "validation" });
    // If the verified domain is removed later, the stale canonical is not emitted publicly.
    expect((await getPublicSeo(db, a.store, { kind: "home" }))?.canonicalUrl).toBe("https://can.example.org/");
    await removeDomain(db, a.ctx, d.id);
    expect((await getPublicSeo(db, a.store, { kind: "home" }))?.canonicalUrl).toBeNull();
  });

  it("is permission-gated: manager yes, staff and analyst no", async () => {
    const { ctx, store } = await setup("seop");
    const input = { entityType: "home" as const, metaTitle: "x", metaDescription: "", robots: "index" as const, ogTitle: "", ogDescription: "" };
    await expect(upsertSeoMeta(db, asRole(ctx, "manager"), store.id, input)).resolves.toBeTruthy();
    for (const role of ["staff", "analyst"] as Role[]) {
      const c = asRole(ctx, role);
      await expect(upsertSeoMeta(db, c, store.id, input)).rejects.toMatchObject({ code: "forbidden" });
      await expect(getSeoMeta(db, c, store.id, "home", null)).rejects.toMatchObject({ code: "forbidden" });
      await expect(listSeoStatus(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(createRedirect(db, c, store.id, { fromPath: "/a", toPath: "/b" })).rejects.toMatchObject({ code: "forbidden" });
      await expect(listRedirects(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("cross-tenant: no read, write, list or public leak", async () => {
    const a = await setup("seoa");
    const b = await setup("seob");
    const pa = await sellable(a.ctx, a.store, "Scarf");
    await upsertSeoMeta(db, a.ctx, a.store.id, { entityType: "product", entityId: pa.p.id, metaTitle: "Secret title", metaDescription: "", robots: "index", ogTitle: "", ogDescription: "" });
    await expect(getSeoMeta(db, b.ctx, a.store.id, "product", pa.p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(listSeoStatus(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(upsertSeoMeta(db, b.ctx, a.store.id, { entityType: "home", metaTitle: "x", metaDescription: "", robots: "index", ogTitle: "", ogDescription: "" })).rejects.toMatchObject({ code: "not_found" });
    // B reading with B's own store and A's entity id sees nothing.
    expect(await getSeoMeta(db, b.ctx, b.store.id, "product", pa.p.id)).toBeNull();
    // Public read for B's store with A's product slug sees nothing.
    expect(await getPublicSeo(db, b.store, { kind: "product", slug: pa.p.slug })).toBeNull();
    expect((await getPublicSeo(db, a.store, { kind: "product", slug: pa.p.slug }))?.metaTitle).toBe("Secret title");
    // composite FK
    await expect(db.insert(seoMeta).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, entityType: "home" })).rejects.toThrow();
    await expect(db.insert(storeRedirects).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, fromPath: "/x", toPath: "/y" })).rejects.toThrow();
    // DB check: home must not carry an id, others must.
    await expect(db.insert(seoMeta).values({ tenantId: a.ctx.tenantId, storeId: a.store.id, entityType: "product" })).rejects.toThrow();
  });

  it("lists which entities lack titles and descriptions", async () => {
    const { ctx, store } = await setup("sst");
    const cat = await createCategory(db, ctx, store.id, { name: "Winter" });
    const prod = await sellable(ctx, store, "Wool Cap", { categoryId: cat.id });
    const draft = await sellable(ctx, store, "Draft Hat", { status: "draft" });
    let s = await listSeoStatus(db, ctx, store.id);
    const find = (id: string | null, type: string) => s.entities.find((e) => e.entityId === id && e.entityType === type)!;
    expect(find(null, "home")).toMatchObject({ hasTitle: false, hasDescription: false, path: "/" });
    expect(find(prod.p.id, "product")).toMatchObject({ hasTitle: false, public: true, path: `/products/${prod.p.slug}` });
    expect(find(draft.p.id, "product").public).toBe(false);
    expect(find(cat.id, "category").path).toBe(`/shop?category=${cat.slug}`);
    const before = s.missingTitles;
    expect(before).toBe(s.entities.length);
    await upsertSeoMeta(db, ctx, store.id, { entityType: "product", entityId: prod.p.id, metaTitle: "Wool cap", metaDescription: "", robots: "index", ogTitle: "", ogDescription: "" });
    s = await listSeoStatus(db, ctx, store.id);
    expect(find(prod.p.id, "product")).toMatchObject({ hasTitle: true, hasDescription: false });
    expect(s.missingTitles).toBe(before - 1);
    expect(s.missingDescriptions).toBe(before);
    // Other tenants' entities never appear.
    const other = await setup("sst2");
    await sellable(other.ctx, other.store, "Other Thing");
    expect(s.entities.some((e) => e.name === "Other Thing")).toBe(false);
  });
});

describe("redirects", () => {
  it("creates, lists and deletes; rejects duplicates, external hosts, loops and long chains", async () => {
    const { ctx, store } = await setup("red");
    const r1 = await createRedirect(db, ctx, store.id, { fromPath: "/old-scarf/", toPath: "/products/scarf", status: 301 });
    expect(r1).toMatchObject({ fromPath: "/old-scarf", toPath: "/products/scarf", status: 301, tenantId: ctx.tenantId });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/old-scarf", toPath: "/x" })).rejects.toMatchObject({ code: "conflict" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/e", toPath: "https://evil.com/x" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.any(String) } });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/e", toPath: "//evil.com" })).rejects.toMatchObject({ code: "validation" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/cart", toPath: "/shop" })).rejects.toMatchObject({ code: "validation" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/same", toPath: "/same" })).rejects.toMatchObject({ code: "validation" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/products/scarf", toPath: "/old-scarf" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.stringContaining("loop") } });
    await createRedirect(db, ctx, store.id, { fromPath: "/a", toPath: "/old-scarf", status: 302 }); // a > old-scarf > products/scarf = 2 hops
    await createRedirect(db, ctx, store.id, { fromPath: "/z", toPath: "/a" }); // 3 hops
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/zz", toPath: "/z" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.stringContaining("chain") } });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/q", toPath: "/a", status: 307 as never })).rejects.toMatchObject({ code: "validation" });
    expect((await listRedirects(db, ctx, store.id)).map((r) => r.fromPath)).toEqual(["/a", "/old-scarf", "/z"]);
    // Public lookup: normalised path, scoped to the store.
    expect(await findPublicRedirect(db, store, "/old-scarf/")).toEqual({ toPath: "/products/scarf", status: 301 });
    expect(await findPublicRedirect(db, store, "/nope")).toBeNull();
    await deleteRedirect(db, ctx, store.id, r1.id);
    expect(await findPublicRedirect(db, store, "/old-scarf")).toBeNull();
    await expect(deleteRedirect(db, ctx, store.id, r1.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("caps redirects at 500 per store", async () => {
    const { ctx, store } = await setup("cap5");
    await db.insert(storeRedirects).values(Array.from({ length: 500 }, (_, i) => ({ tenantId: ctx.tenantId, storeId: store.id, fromPath: `/old-${i}`, toPath: "/shop" })));
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/one-more", toPath: "/shop" })).rejects.toMatchObject({ code: "validation", fieldErrors: { toPath: expect.stringContaining("500") } });
  });

  it("cross-tenant: cannot list, delete or look up another tenant's redirects", async () => {
    const a = await setup("reda");
    const b = await setup("redb");
    const r = await createRedirect(db, a.ctx, a.store.id, { fromPath: "/secret-old", toPath: "/shop" });
    await expect(listRedirects(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(deleteRedirect(db, b.ctx, a.store.id, r.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(deleteRedirect(db, b.ctx, b.store.id, r.id)).rejects.toMatchObject({ code: "not_found" });
    expect(await findPublicRedirect(db, b.store, "/secret-old")).toBeNull();
    // The same from_path is independent per store.
    await expect(createRedirect(db, b.ctx, b.store.id, { fromPath: "/secret-old", toPath: "/shop" })).resolves.toBeTruthy();
    expect((await listRedirects(db, a.ctx, a.store.id))[0]!.toPath).toBe("/shop");
  });
});

describe("sitemap entries", () => {
  it("lists only published, indexable content of an open store, with lastmod from updated_at", async () => {
    const { ctx, store } = await setup("sm");
    const cat = await createCategory(db, ctx, store.id, { name: "Scarves" });
    const emptyCat = await createCategory(db, ctx, store.id, { name: "Empty" });
    const live = await sellable(ctx, store, "Live Scarf", { categoryId: cat.id });
    const hidden = await sellable(ctx, store, "Hidden Scarf");
    const draft = await sellable(ctx, store, "Draft Scarf", { status: "draft" });
    // active product with NO variant is not shoppable
    const bare = await createProduct(db, ctx, store.id, { name: "Bare", basePriceMinor: 100, status: "active" });
    // archived-only variants: not shoppable
    const arch = await sellable(ctx, store, "Archived Var");
    await db.update(variants).set({ archivedAt: new Date() }).where(eq(variants.id, arch.variant.id));
    const [about] = await db.select().from(storePages).where(and(eq(storePages.storeId, store.id), eq(storePages.slug, "about")));
    await updateStorePage(db, ctx, store.id, about!.id, { title: "About", body: "We make scarves.", published: true });
    await upsertSeoMeta(db, ctx, store.id, { entityType: "product", entityId: hidden.p.id, metaTitle: "", metaDescription: "", robots: "noindex", ogTitle: "", ogDescription: "" });

    // Draft store: no sitemap at all.
    const [asDraft] = await db.select().from(stores).where(eq(stores.id, store.id));
    expect(await listSitemapEntries(db, asDraft!, "https://x.example")).toBeNull();

    await setStatus(store.id, "active");
    const [open] = await db.select().from(stores).where(eq(stores.id, store.id));
    const entries = (await listSitemapEntries(db, open!, "https://x.example/"))!;
    const locs = entries.map((e) => e.loc);
    expect(locs).toContain("https://x.example/");
    expect(locs).toContain("https://x.example/shop");
    expect(locs).toContain(`https://x.example/products/${live.p.slug}`);
    expect(locs).toContain("https://x.example/shop?category=" + cat.slug);
    expect(locs).toContain("https://x.example/pages/about");
    expect(locs).not.toContain(`https://x.example/products/${hidden.p.slug}`); // noindex
    expect(locs).not.toContain(`https://x.example/products/${draft.p.slug}`);
    expect(locs).not.toContain(`https://x.example/products/${bare.slug}`);
    expect(locs).not.toContain(`https://x.example/products/${arch.p.slug}`);
    expect(locs.some((l) => l.includes(emptyCat.slug))).toBe(false);
    expect(locs.some((l) => /cart|checkout|order/.test(l))).toBe(false);
    // unpublished pages (the other defaults) are not listed
    expect(locs.filter((l) => l.includes("/pages/"))).toEqual(["https://x.example/pages/about"]);
    const prodEntry = entries.find((e) => e.loc.endsWith(`/products/${live.p.slug}`))!;
    const [row] = await db.select().from(products).where(eq(products.id, live.p.id));
    expect(prodEntry.lastmod.getTime()).toBe(row!.updatedAt.getTime());
    // noindex on home removes home only
    await upsertSeoMeta(db, ctx, store.id, { entityType: "home", metaTitle: "", metaDescription: "", robots: "noindex", ogTitle: "", ogDescription: "" });
    expect((await listSitemapEntries(db, open!, "https://x.example"))!.map((e) => e.loc)).not.toContain("https://x.example/");
  });

  it("never lists another tenant's content and caps at 5000 URLs", async () => {
    const a = await setup("smc");
    const b = await setup("smd");
    await sellable(b.ctx, b.store, "Other Tenant Scarf");
    await setStatus(a.store.id, "active");
    await setStatus(b.store.id, "active");
    // 5,005 active products with a priced variant via bulk insert.
    const n = MAX_SITEMAP_URLS + 5;
    const prodRows = Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), tenantId: a.ctx.tenantId, storeId: a.store.id, name: `P${i}`, slug: `p-${i}`, status: "active" as const, basePriceMinor: 100, currency: "INR" }));
    for (let i = 0; i < prodRows.length; i += 1000) await db.insert(products).values(prodRows.slice(i, i + 1000));
    const varRows = prodRows.map((p, i) => ({ tenantId: a.ctx.tenantId, storeId: a.store.id, productId: p.id, sku: `SKU-${i}`, title: "Default" }));
    for (let i = 0; i < varRows.length; i += 1000) await db.insert(variants).values(varRows.slice(i, i + 1000));
    const [openA] = await db.select().from(stores).where(eq(stores.id, a.store.id));
    const entries = (await listSitemapEntries(db, openA!, "https://a.example"))!;
    expect(entries).toHaveLength(MAX_SITEMAP_URLS);
    expect(entries.some((e) => e.loc.includes("other-tenant"))).toBe(false);
    const [openB] = await db.select().from(stores).where(eq(stores.id, b.store.id));
    const eb = (await listSitemapEntries(db, openB!, "https://b.example"))!;
    expect(eb.some((e) => e.loc.includes("/p-"))).toBe(false);
    expect(eb.some((e) => e.loc.includes("other-tenant-scarf"))).toBe(true);
  }, 120_000);
});
