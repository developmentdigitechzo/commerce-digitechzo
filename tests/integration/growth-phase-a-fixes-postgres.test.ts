/**
 * Opt-in: proves the Phase A fixes under REAL concurrent connections (PGlite serialises queries, so it cannot race).
 * Use a throwaway database; it is migrated and written to.
 *   TEST_DATABASE_URL=postgres://user:pw@host:5432/emptydb npx vitest run tests/integration/growth-phase-a-fixes-postgres.test.ts
 * Skipped when TEST_DATABASE_URL is not set.
 */
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb } from "@/server/db/factory";
import { storeDomains, storeRedirects } from "@/server/db/schema";
import { addCustomDomain, setPrimary, txtRecordName, txtRecordValue, verifyDomain, type DnsResolver } from "@/server/modules/domains";
import { createRedirect } from "@/server/modules/seo";
import { createNativeStore } from "@/server/modules/stores";
import { makeTenant } from "../helpers";

const url = process.env.TEST_DATABASE_URL;
const profile = { name: "PG Fixes", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
const proof = (d: { hostname: string; verificationToken: string }): DnsResolver => ({
  async resolveTxt(name) {
    if (name !== txtRecordName(d.hostname)) throw Object.assign(new Error("nf"), { code: "ENOTFOUND" });
    return [[txtRecordValue(d.verificationToken)]];
  },
});

describe.skipIf(!url)("Phase A fixes on real Postgres", () => {
  it("B1/B2: caps hold with parallel connections", async () => {
    const db = await createDb({ databaseUrl: url });
    process.env.STORE_ROOT_DOMAIN = "shops.example.net";
    const ctx = await makeTenant(db, "pgcap");
    const store = await createNativeStore(db, ctx, profile);
    await db.insert(storeRedirects).values(Array.from({ length: 498 }, (_, i) => ({ tenantId: ctx.tenantId, storeId: store.id, fromPath: `/old-${i}`, toPath: "/shop" })));
    const reds = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => createRedirect(db, ctx, store.id, { fromPath: `/new-${i}`, toPath: "/shop" })));
    expect(reds.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    await db.insert(storeDomains).values(Array.from({ length: 8 }, (_, i) => ({ tenantId: ctx.tenantId, storeId: store.id, hostname: `seed${i}.pgcap.example.org`, verificationToken: `t${i}` })));
    const doms = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => addCustomDomain(db, ctx, store.id, `n${i}.pgcap.example.org`)));
    expect(doms.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(n).toBe(10);
  }, 60_000);

  it("setPrimary: concurrent calls end with exactly one primary and no raw database error", async () => {
    const db = await createDb({ databaseUrl: url });
    const ctx = await makeTenant(db, "pgprim");
    const store = await createNativeStore(db, ctx, profile);
    const ds: Awaited<ReturnType<typeof addCustomDomain>>[] = [];
    for (const h of ["p1.pgprim.example.org", "p2.pgprim.example.org", "p3.pgprim.example.org"]) {
      const d = await addCustomDomain(db, ctx, store.id, h);
      await verifyDomain(db, ctx, d.id, proof(d));
      ds.push(d);
    }
    const res = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => setPrimary(db, ctx, store.id, ds[i % 3]!.id)));
    for (const r of res) if (r.status === "rejected") expect(r.reason).toMatchObject({ name: "DomainError" });
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.storeId, store.id));
    expect(rows.filter((r) => r.isPrimary)).toHaveLength(1);
  }, 60_000);

  it("squatting: two tenants race to verify the same hostname; exactly one wins", async () => {
    const db = await createDb({ databaseUrl: url });
    const a = await makeTenant(db, "pgsqa");
    const b = await makeTenant(db, "pgsqb");
    const sa = await createNativeStore(db, a, profile);
    const sb = await createNativeStore(db, b, profile);
    const da = await addCustomDomain(db, a, sa.id, "race.pgsq.example.org");
    const dbRow = await addCustomDomain(db, b, sb.id, "race.pgsq.example.org");
    const both: DnsResolver = {
      async resolveTxt() {
        return [[txtRecordValue(da.verificationToken)], [txtRecordValue(dbRow.verificationToken)]];
      },
    };
    const res = await Promise.allSettled([verifyDomain(db, a, da.id, both), verifyDomain(db, b, dbRow.id, both)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason?.code === "conflict")).toBe(true);
    const rows = await db.select().from(storeDomains).where(eq(storeDomains.hostname, "race.pgsq.example.org"));
    expect(rows.filter((r) => r.dnsStatus === "verified")).toHaveLength(1);
  }, 60_000);
});
