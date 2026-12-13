/** Regression tests for the second review + bug hunt of the domains / SEO / brand pass (RV2), database level. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
let db: Db;
vi.mock("@/server/db/client", () => ({ getDb: async () => db }));

import { auditLogs, storeDomains, stores, type Store } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import {
  MAX_DOMAINS_PER_STORE,
  addCustomDomain,
  listDomains,
  reverifyDueDomains,
  setPrimary,
  txtRecordName,
  txtRecordValue,
  verifyDomain,
  type DnsResolver,
} from "@/server/modules/domains";
import { allowedCanonicalHosts, createRedirect, findPublicRedirect } from "@/server/modules/seo";
import { GET as robotsGet } from "@/app/d/[host]/robots.txt/route";
import { GET as sitemapGet } from "@/app/d/[host]/sitemap.xml/route";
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

type Row = { hostname: string; verificationToken: string };
/** DNS that returns these tokens (all at the ownership name), or a failure code. */
function dns(host: string, tokens: string[] | { code: string }): DnsResolver {
  return {
    async resolveTxt(name) {
      if (name !== txtRecordName(host)) throw Object.assign(new Error("nx"), { code: "ENOTFOUND" });
      if (!Array.isArray(tokens)) throw Object.assign(new Error("dns"), { code: tokens.code });
      return tokens.map((t) => [txtRecordValue(t)]);
    },
  };
}
const proof = (d: Row) => dns(d.hostname, [d.verificationToken]);
const gone = (d: Row) => dns(d.hostname, []);
const DAY = 24 * 60 * 60 * 1000;
const age = (id: string, ms: number) => db.update(storeDomains).set({ createdAt: new Date(Date.now() - ms) }).where(eq(storeDomains.id, id));
const rowOf = async (id: string) => (await db.select().from(storeDomains).where(eq(storeDomains.id, id)))[0]!;

describe("RV2-01 a downgraded, once-verified domain can be re-verified after 14 days", () => {
  it("is not shown or treated as expired, and a good record verifies it again", async () => {
    const { ctx, store } = await setup("rv1");
    const d = await addCustomDomain(db, ctx, store.id, "once.example.org");
    await verifyDomain(db, ctx, d.id, proof(d));
    await db.update(storeDomains).set({ dnsStatus: "pending", isPrimary: false }).where(eq(storeDomains.id, d.id));
    await age(d.id, 40 * DAY);
    const listed = (await listDomains(db, ctx, store.id)).domains.find((x) => x.id === d.id)!;
    expect(listed.expired).toBe(false);
    const r = await verifyDomain(db, ctx, d.id, proof(d));
    expect(r.outcome).toBe("verified");
    expect(r.domain.dnsStatus).toBe("verified");
  });
  it("a never-verified claim older than 14 days is still expired and cannot be verified", async () => {
    const { ctx, store } = await setup("rv1b");
    const d = await addCustomDomain(db, ctx, store.id, "never.example.org");
    await age(d.id, 20 * DAY);
    expect((await listDomains(db, ctx, store.id)).domains[0]!.expired).toBe(true);
    await expect(verifyDomain(db, ctx, d.id, proof(d))).rejects.toMatchObject({ code: "validation" });
  });
});

describe("RV2-02 manual re-check of a verified domain follows the 3-strike rule", () => {
  it("one or two misses keep it verified and primary; the third downgrades; a hit resets the counter", async () => {
    const { ctx, store } = await setup("rv2");
    const d = await addCustomDomain(db, ctx, store.id, "strikes.example.org");
    await verifyDomain(db, ctx, d.id, proof(d));
    await setPrimary(db, ctx, store.id, d.id);

    let r = await verifyDomain(db, ctx, d.id, gone(d));
    expect(r.outcome).toBe("not_found");
    expect(r.domain).toMatchObject({ dnsStatus: "verified", isPrimary: true, consecutiveFailures: 1 });
    r = await verifyDomain(db, ctx, d.id, gone(d));
    expect(r.domain).toMatchObject({ dnsStatus: "verified", isPrimary: true, consecutiveFailures: 2 });
    r = await verifyDomain(db, ctx, d.id, proof(d));
    expect(r.domain).toMatchObject({ dnsStatus: "verified", consecutiveFailures: 0 });

    await db.update(storeDomains).set({ consecutiveFailures: 2 }).where(eq(storeDomains.id, d.id)); // (the per-store DNS rate limit allows 5 checks in a burst)
    expect((await rowOf(d.id)).dnsStatus).toBe("verified");
    r = await verifyDomain(db, ctx, d.id, gone(d));
    expect(r.domain).toMatchObject({ dnsStatus: "pending", isPrimary: false });
  });
  it("first-time verification keeps its behaviour (a miss is just not found)", async () => {
    const { ctx, store } = await setup("rv2b");
    const d = await addCustomDomain(db, ctx, store.id, "fresh.example.org");
    const r = await verifyDomain(db, ctx, d.id, gone(d));
    expect(r.domain.dnsStatus).toBe("pending");
  });
});

describe("RV2-03 a stale verified claim cannot block the real owner", () => {
  it("B proves ownership, A's record is gone: A is downgraded, B verifies", async () => {
    const a = await setup("rv3a");
    const b = await setup("rv3b");
    // Both added the name while unproven (unproven rows never block); A proved it first and went primary.
    const da = await addCustomDomain(db, a.ctx, a.store.id, "handover.example.org");
    const db_ = await addCustomDomain(db, b.ctx, b.store.id, "handover.example.org");
    await verifyDomain(db, a.ctx, da.id, proof(da));
    await setPrimary(db, a.ctx, a.store.id, da.id);
    const r = await verifyDomain(db, b.ctx, db_.id, proof(db_));
    expect(r.outcome).toBe("verified");
    expect(r.domain.dnsStatus).toBe("verified");
    // (the shared TXT name now holds B's token, so A's record is "present but wrong": failed, never verified, not primary)
    expect(await rowOf(da.id)).toMatchObject({ dnsStatus: "failed", isPrimary: false, sslStatus: "not_started" });
    const lost = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, a.ctx.tenantId), eq(auditLogs.action, "domain.verification_lost")));
    expect(lost).toHaveLength(1);
  });
  it("A still proves the name: B gets the generic conflict, nothing about A", async () => {
    const a = await setup("rv3c");
    const b = await setup("rv3d");
    const da = await addCustomDomain(db, a.ctx, a.store.id, "contested.example.org");
    const dbb = await addCustomDomain(db, b.ctx, b.store.id, "contested.example.org");
    await verifyDomain(db, a.ctx, da.id, proof(da));
    const both = dns(da.hostname, [da.verificationToken, dbb.verificationToken]);
    const err = await verifyDomain(db, b.ctx, dbb.id, both).catch((e) => e);
    expect(err).toMatchObject({ code: "conflict" });
    for (const secret of [a.ctx.tenantId, a.store.id, a.store.slug!, "Aurora"]) expect(JSON.stringify([err.message, err.fieldErrors])).not.toContain(secret);
    expect((await rowOf(da.id)).dnsStatus).toBe("verified");
    expect((await rowOf(dbb.id)).dnsStatus).not.toBe("verified");
  });
  it("A's re-check could not complete (DNS failure): A is kept, B gets the conflict", async () => {
    const a = await setup("rv3e");
    const b = await setup("rv3f");
    const da = await addCustomDomain(db, a.ctx, a.store.id, "flaky.example.org");
    const dbb = await addCustomDomain(db, b.ctx, b.store.id, "flaky.example.org");
    await verifyDomain(db, a.ctx, da.id, proof(da));
    let calls = 0;
    const resolver: DnsResolver = {
      async resolveTxt() {
        calls += 1;
        if (calls === 1) return [[txtRecordValue(dbb.verificationToken)]];
        throw Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
      },
    };
    await expect(verifyDomain(db, b.ctx, dbb.id, resolver)).rejects.toMatchObject({ code: "conflict" });
    expect((await rowOf(da.id)).dnsStatus).toBe("verified");
  });
});

describe("RV2-04 redirects with non-ASCII paths", () => {
  it("a rule stored in one spelling is found by the other", async () => {
    const { ctx, store } = await setup("rv4", "active");
    await createRedirect(db, ctx, store.id, { fromPath: "/साड़ी-पुरानी", toPath: "/products/saree" });
    await createRedirect(db, ctx, store.id, { fromPath: "/caf%C3%A9", toPath: "/shop" });
    const ref = { id: store.id, tenantId: store.tenantId } as Parameters<typeof findPublicRedirect>[1];
    expect(await findPublicRedirect(db, ref, "/%E0%A4%B8%E0%A4%BE%E0%A4%A1%E0%A4%BC%E0%A5%80-%E0%A4%AA%E0%A5%81%E0%A4%B0%E0%A4%BE%E0%A4%A8%E0%A5%80")).toMatchObject({ toPath: "/products/saree" });
    expect(await findPublicRedirect(db, ref, "/साड़ी-पुरानी")).toMatchObject({ toPath: "/products/saree" });
    expect(await findPublicRedirect(db, ref, "/café")).toMatchObject({ toPath: "/shop" });
    expect(await findPublicRedirect(db, ref, "/caf%c3%a9/")).toMatchObject({ toPath: "/shop" });
  });
  it("rejects malformed escapes and detects a loop across spellings", async () => {
    const { ctx, store } = await setup("rv4b", "active");
    for (const bad of ["/%", "/%zz"]) {
      await expect(createRedirect(db, ctx, store.id, { fromPath: bad, toPath: "/x" })).rejects.toMatchObject({ code: "validation" });
      await expect(createRedirect(db, ctx, store.id, { fromPath: "/ok", toPath: bad })).rejects.toMatchObject({ code: "validation" });
    }
    await createRedirect(db, ctx, store.id, { fromPath: "/café", toPath: "/menu" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/menu", toPath: "/caf%C3%A9" })).rejects.toMatchObject({ code: "validation" });
    await expect(createRedirect(db, ctx, store.id, { fromPath: "/caf%C3%A9", toPath: "/other" })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("RV2-10 canonical URLs need the default port", () => {
  it("a verified custom domain with an explicit non-default port is refused", async () => {
    const { ctx, store } = await setup("rv10");
    const d = await addCustomDomain(db, ctx, store.id, "ported.example.org");
    await verifyDomain(db, ctx, d.id, proof(d));
    const policy = await allowedCanonicalHosts(db, store);
    expect(policy.allows(new URL("https://ported.example.org/x"))).toBe(true);
    expect(policy.allows(new URL("https://ported.example.org:443/x"))).toBe(true);
    expect(policy.allows(new URL("https://ported.example.org:8443/x"))).toBe(false);
    expect(policy.allows(new URL(`https://${store.slug}.shops.example.net:8443/x`))).toBe(false);
    expect(policy.allows(new URL(`https://${store.slug}.shops.example.net/x`))).toBe(true);
    expect(policy.allows(new URL(`https://app.example.net:8443/s/${store.slug}/x`))).toBe(false);
    expect(policy.allows(new URL(`https://app.example.net/s/${store.slug}/x`))).toBe(true);
  });
});

describe("RV2-11 expired rows do not use up the domain cap", () => {
  it("a store full of expired never-verified rows can still add a domain", async () => {
    const { ctx, store } = await setup("rv11");
    for (let i = 0; i < MAX_DOMAINS_PER_STORE; i++) {
      const d = await addCustomDomain(db, ctx, store.id, `stale${i}.example.org`);
      await age(d.id, 20 * DAY);
    }
    await expect(addCustomDomain(db, ctx, store.id, "newest.example.org")).resolves.toMatchObject({ hostname: "newest.example.org" });
    // Live rows still count: fill the cap with fresh ones.
    const other = await setup("rv11b");
    for (let i = 0; i < MAX_DOMAINS_PER_STORE; i++) await addCustomDomain(db, other.ctx, other.store.id, `live${i}.example.org`);
    await expect(addCustomDomain(db, other.ctx, other.store.id, "toomany.example.org")).rejects.toMatchObject({ code: "limit_reached" });
  });
});

describe("RV2-12 robots.txt and sitemap.xml of a non-canonical verified host redirect", () => {
  it("answers 308 to the same path on the canonical origin", async () => {
    const { ctx, store } = await setup("rv12", "active");
    const main = await addCustomDomain(db, ctx, store.id, "main.example.org");
    const alias = await addCustomDomain(db, ctx, store.id, "alias.example.org");
    await verifyDomain(db, ctx, main.id, proof(main));
    await verifyDomain(db, ctx, alias.id, proof(alias));
    await setPrimary(db, ctx, store.id, main.id);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, main.id));
    const req = new Request("https://alias.example.org/robots.txt");
    const params = (host: string) => ({ params: Promise.resolve({ host }) });
    const r1 = await robotsGet(req, params("alias.example.org"));
    expect(r1.status).toBe(308);
    expect(r1.headers.get("location")).toBe("https://main.example.org/robots.txt");
    const r2 = await sitemapGet(req, params("alias.example.org"));
    expect(r2.status).toBe(308);
    expect(r2.headers.get("location")).toBe("https://main.example.org/sitemap.xml");
    // The canonical host itself still answers 200.
    expect((await robotsGet(req, params("main.example.org"))).status).toBe(200);
    // An unknown host is still a 404.
    expect((await robotsGet(req, params("nobody.example.org"))).status).toBe(404);
  });
});

describe("RV2-14 a hung DNS lookup cannot hold the re-check batch", () => {
  it("times out the lookup (counted as lookup failed) and stops before the next one when asked", async () => {
    const { ctx, store } = await setup("rv14");
    const d = await addCustomDomain(db, ctx, store.id, "hung.example.org");
    await verifyDomain(db, ctx, d.id, proof(d));
    await db.update(storeDomains).set({ lastCheckedAt: new Date(Date.now() - 2 * DAY) }).where(eq(storeDomains.id, d.id));
    const hung: DnsResolver = { resolveTxt: () => new Promise(() => undefined) };
    const t0 = Date.now();
    const s = await reverifyDueDomains(db, hung, { limit: 5, lookupTimeoutMs: 500 });
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(s).toMatchObject({ checked: 1, lookupFailed: 1, downgraded: 0 });
    expect((await rowOf(d.id)).dnsStatus).toBe("verified");

    let lookups = 0;
    const counting: DnsResolver = { resolveTxt: async () => (lookups++, []) };
    const none = await reverifyDueDomains(db, counting, { limit: 5, shouldStop: () => true });
    expect(none.checked).toBe(0);
    expect(lookups).toBe(0);
  });
});

export type { Store };
