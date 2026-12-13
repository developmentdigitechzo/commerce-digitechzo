import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, brandProfileVersions, brandProfiles, type Role } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct } from "@/server/modules/catalogue";
import {
  AI_CONTEXT_MAX_CHARS,
  buildAiBrandContext,
  getBrandProfile,
  getBrandVersionContent,
  listBrandVersions,
  revertBrandVersion,
  upsertBrandProfile,
  type BrandProfileInput,
} from "@/server/modules/brand-profile";
import { emptyBrandContent } from "@/lib/brand-profile";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const storeInput = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "br") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, storeInput);
  return { ctx, store };
}
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const input = (over: Partial<BrandProfileInput> = {}): BrandProfileInput => ({ ...emptyBrandContent(), brandName: "Aurora Goods", voice: "friendly", ...over });
const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");

describe("getBrandProfile", () => {
  it("returns an empty default and writes nothing", async () => {
    const { ctx, store } = await setup("get");
    const v = await getBrandProfile(db, ctx, store.id);
    expect(v).toMatchObject({ saved: false, version: 0, updatedAt: null });
    expect(v.content).toEqual(emptyBrandContent());
    expect(await db.select().from(brandProfiles).where(eq(brandProfiles.storeId, store.id))).toHaveLength(0);
    expect(await db.select().from(brandProfileVersions).where(eq(brandProfileVersions.storeId, store.id))).toHaveLength(0);
    expect(await listBrandVersions(db, ctx, store.id)).toEqual([]);
  });
});

describe("saving, history and revert", () => {
  it("saves, reads back, and appends one version per real change", async () => {
    const { ctx, store } = await setup("save");
    const r1 = await upsertBrandProfile(db, ctx, store.id, input({ description: "Cotton sarees", brandColours: ["#ABCDEF"], approvedClaims: ["Free returns"], contentLanguage: "ta" }));
    expect(r1).toMatchObject({ version: 1, changed: true });
    const got = await getBrandProfile(db, ctx, store.id);
    expect(got).toMatchObject({ saved: true, version: 1 });
    expect(got.content).toMatchObject({ brandName: "Aurora Goods", brandColours: ["#abcdef"], contentLanguage: "ta", voice: "friendly" });

    // Identical content: no new version.
    const same = await upsertBrandProfile(db, ctx, store.id, input({ description: "Cotton sarees", brandColours: ["#abcdef"], approvedClaims: ["Free returns"], contentLanguage: "ta" }));
    expect(same).toMatchObject({ version: 1, changed: false });

    const r2 = await upsertBrandProfile(db, ctx, store.id, input({ description: "Cotton sarees", brandColours: ["#abcdef"], approvedClaims: ["Free returns"], contentLanguage: "ta", voice: "luxury" }));
    expect(r2).toMatchObject({ version: 2, changed: true, changedFields: ["voice"] });
    const versions = await listBrandVersions(db, ctx, store.id);
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions[0]!.createdBy).toBe(ctx.userId);
    expect(versions[1]!.changedFields).toContain("brandName");
  });

  it("revert restores old content as a NEW version and never edits old rows (append-only)", async () => {
    const { ctx, store } = await setup("rev");
    await upsertBrandProfile(db, ctx, store.id, input({ description: "one" }));
    await upsertBrandProfile(db, ctx, store.id, input({ description: "two" }));
    const before = await db.select().from(brandProfileVersions).where(eq(brandProfileVersions.storeId, store.id));
    const r = await revertBrandVersion(db, ctx, store.id, 1);
    expect(r).toMatchObject({ version: 3, changed: true });
    expect((await getBrandProfile(db, ctx, store.id)).content.description).toBe("one");
    const after = await db.select().from(brandProfileVersions).where(eq(brandProfileVersions.storeId, store.id));
    expect(after).toHaveLength(3);
    for (const old of before) expect(after.find((a) => a.id === old.id)).toEqual(old);
    const v3 = after.find((a) => a.version === 3)!;
    expect(v3).toMatchObject({ action: "revert", revertedFromVersion: 1 });
    expect((await getBrandVersionContent(db, ctx, store.id, 2)).description).toBe("two");
    // Reverting to what is already current is refused rather than adding noise.
    expect(await code(revertBrandVersion(db, ctx, store.id, 3))).toBe("validation");
    expect(await code(revertBrandVersion(db, ctx, store.id, 99))).toBe("not_found");
  });

  it("detects concurrent edits with expectedVersion", async () => {
    const { ctx, store } = await setup("cc");
    await upsertBrandProfile(db, ctx, store.id, input({ expectedVersion: 0 }));
    expect(await code(upsertBrandProfile(db, ctx, store.id, input({ description: "x", expectedVersion: 0 })))).toBe("conflict");
    expect(await code(upsertBrandProfile(db, ctx, store.id, input({ description: "x", expectedVersion: 1 })))).toBe("ok");
    expect(await code(revertBrandVersion(db, ctx, store.id, 1, { expectedVersion: 1 }))).toBe("conflict");
  });

  it("returns field errors for invalid input and writes nothing", async () => {
    const { ctx, store } = await setup("val");
    const err = await upsertBrandProfile(db, ctx, store.id, input({ description: "<script>x</script>", brandColours: ["nope"] })).catch((e) => e);
    expect(err.code).toBe("validation");
    expect(Object.keys(err.fieldErrors)).toEqual(expect.arrayContaining(["description", "brandColours.0"]));
    expect((await getBrandProfile(db, ctx, store.id)).saved).toBe(false);
  });

  it("writes an audit row with field names only, never the free text", async () => {
    const { ctx, store } = await setup("aud");
    await upsertBrandProfile(db, ctx, store.id, input({ description: "very private plan SECRET-TEXT" }));
    await revertBrandVersion(db, ctx, store.id, 1).catch(() => undefined);
    const rows = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.targetType, "brand_profile")));
    expect(rows.map((r) => r.action)).toContain("brand.profile_saved");
    expect(JSON.stringify(rows)).not.toContain("SECRET-TEXT");
    expect(rows[0]!.actorId).toBe(ctx.userId);
  });
});

describe("tenant isolation", () => {
  it("tenant B cannot read, write, list or revert tenant A's profile", async () => {
    const a = await setup("isoA");
    const b = await setup("isoB");
    await upsertBrandProfile(db, a.ctx, a.store.id, input({ description: "A only" }));
    await upsertBrandProfile(db, a.ctx, a.store.id, input({ description: "A only 2" }));

    expect(await code(getBrandProfile(db, b.ctx, a.store.id))).toBe("not_found");
    expect(await code(listBrandVersions(db, b.ctx, a.store.id))).toBe("not_found");
    expect(await code(getBrandVersionContent(db, b.ctx, a.store.id, 1))).toBe("not_found");
    expect(await code(upsertBrandProfile(db, b.ctx, a.store.id, input({ description: "hijack" })))).toBe("not_found");
    expect(await code(revertBrandVersion(db, b.ctx, a.store.id, 1))).toBe("not_found");
    expect(await code(buildAiBrandContext(db, b.ctx, a.store.id))).toBe("not_found");

    const mine = await getBrandProfile(db, a.ctx, a.store.id);
    expect(mine.content.description).toBe("A only 2");
    expect(mine.version).toBe(2);
    // B's own store is untouched and independent.
    expect((await getBrandProfile(db, b.ctx, b.store.id)).saved).toBe(false);
  });

  it("a version number from A's store is not readable through B's store", async () => {
    const a = await setup("isoC");
    const b = await setup("isoD");
    await upsertBrandProfile(db, a.ctx, a.store.id, input({ description: "A secret brand plan" }));
    await upsertBrandProfile(db, b.ctx, b.store.id, input({ description: "B plan" }));
    expect((await getBrandVersionContent(db, b.ctx, b.store.id, 1)).description).toBe("B plan");
    await revertBrandVersion(db, b.ctx, b.store.id, 1).catch(() => undefined);
    expect((await getBrandProfile(db, a.ctx, a.store.id)).content.description).toBe("A secret brand plan");
  });
});

describe("permissions", () => {
  it("brand.read: owner/admin/manager/staff/analyst; brand.manage: owner/admin/manager only", async () => {
    const { ctx, store } = await setup("perm");
    await upsertBrandProfile(db, ctx, store.id, input());
    for (const role of ["owner", "admin", "manager", "staff", "analyst"] as Role[]) {
      expect(await code(getBrandProfile(db, asRole(ctx, role), store.id)), `read ${role}`).toBe("ok");
      expect(await code(listBrandVersions(db, asRole(ctx, role), store.id)), `list ${role}`).toBe("ok");
      expect(await code(buildAiBrandContext(db, asRole(ctx, role), store.id)), `ctx ${role}`).toBe("ok");
    }
    for (const role of ["owner", "admin", "manager"] as Role[]) {
      expect(await code(upsertBrandProfile(db, asRole(ctx, role), store.id, input({ industry: `i-${role}` }))), `write ${role}`).toBe("ok");
    }
    for (const role of ["staff", "analyst"] as Role[]) {
      expect(await code(upsertBrandProfile(db, asRole(ctx, role), store.id, input({ industry: "nope" }))), `write ${role}`).toBe("forbidden");
      expect(await code(revertBrandVersion(db, asRole(ctx, role), store.id, 1)), `revert ${role}`).toBe("forbidden");
    }
  });
});

describe("buildAiBrandContext", () => {
  it("includes brand fields and this store's active products only, with no prices or contact details", async () => {
    const a = await setup("ctxA");
    const b = await setup("ctxB");
    await upsertBrandProfile(
      db,
      a.ctx,
      a.store.id,
      input({
        description: "Handmade sarees. Contact owner@aurora.example or +91 98765 43210. key sk-live-abcdefgh12345678",
        industry: "Clothing",
        voice: "luxury",
        contentLanguage: "ta",
        approvedClaims: ["Free returns"],
        prohibitedClaims: ["guaranteed results"],
        regulatedCategory: true,
        brandColours: ["#112233"],
      }),
    );
    await createProduct(db, a.ctx, a.store.id, { name: "Silk Saree", description: "Pure silk. Ask buyer@example.test", basePriceMinor: 987654, status: "active" });
    await createProduct(db, a.ctx, a.store.id, { name: "Draft Saree", description: "not live", basePriceMinor: 111, status: "draft" });
    await createProduct(db, b.ctx, b.store.id, { name: "OtherTenantWidget", description: "B secret", basePriceMinor: 424242, status: "active" });
    await upsertBrandProfile(db, b.ctx, b.store.id, input({ brandName: "Other Brand", description: "B brand text" }));

    const c = await buildAiBrandContext(db, a.ctx, a.store.id);
    const dump = JSON.stringify(c);
    expect(c.brand).toMatchObject({ voice: "luxury", language: "ta", regulatedCategory: true, approvedClaims: ["Free returns"], prohibitedClaims: ["guaranteed results"] });
    expect(c.products).toEqual([{ name: "Silk Saree", category: null, shortDescription: expect.stringContaining("Pure silk") }]);
    for (const leak of ["OtherTenantWidget", "B secret", "Other Brand", "987654", "424242", "owner@aurora.example", "buyer@example.test", "98765", "sk-live-abcdefgh12345678", "Draft Saree"]) {
      expect(dump, leak).not.toContain(leak);
    }
    expect(dump).not.toMatch(/price|email|phone|customer|order|stock/i);
    expect(c.redactions).toBeGreaterThan(0);
    expect(c.text).toContain("Silk Saree");
    expect(c.text).toContain("Regulated category");
  });

  it("caps products at 20 and total text size, and works with no saved profile", async () => {
    const { ctx, store } = await setup("cap");
    for (let i = 0; i < 25; i++) {
      await createProduct(db, ctx, store.id, { name: `Item ${String(i).padStart(2, "0")}`, description: "d".repeat(400), basePriceMinor: 100, status: "active" });
    }
    const c = await buildAiBrandContext(db, ctx, store.id, { maxProducts: 500 });
    expect(c.profileSaved).toBe(false);
    expect(c.products).toHaveLength(20);
    expect(c.products.every((p) => p.shortDescription.length <= 160)).toBe(true);
    expect(c.text.length).toBeLessThanOrEqual(AI_CONTEXT_MAX_CHARS);
    expect((await buildAiBrandContext(db, ctx, store.id, { includeProducts: false })).products).toEqual([]);
    expect((await buildAiBrandContext(db, ctx, store.id, { maxProducts: 3 })).products).toHaveLength(3);
    // Building context never writes a profile.
    expect(await db.select().from(brandProfiles).where(eq(brandProfiles.storeId, store.id))).toHaveLength(0);
  });
});
