import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, categories, storeCapabilities, storeCommerceSettings, storeConfigVersions, type Role } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { connectCustomStore } from "@/server/modules/integrations";
import { archiveCategory, createCategory, createProduct, updateCategory } from "@/server/modules/catalogue";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { applyTemplate, getTemplateOverview, isCapabilityEnabled, previewRollback, previewTemplate, rollbackToVersion } from "@/server/modules/store-config";
import { provisionStoreTemplate } from "@/server/modules/store-template";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Wear", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "tpl") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  return { ctx, store };
}
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const APPAREL = "apparel-fashion";
const cats = async (storeId: string) => db.select().from(categories).where(eq(categories.storeId, storeId));
const versions = async (storeId: string) => db.select().from(storeConfigVersions).where(eq(storeConfigVersions.storeId, storeId)).orderBy(desc(storeConfigVersions.version));
const settings = async (storeId: string) => (await db.select().from(storeCommerceSettings).where(eq(storeCommerceSettings.storeId, storeId)))[0]!;

describe("provisioning", () => {
  it("records Base as version 1 with the default capabilities, and is idempotent", async () => {
    const { ctx, store } = await setup("prov");
    const v = await versions(store.id);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ version: 1, templateId: "base", source: "provision", tenantId: ctx.tenantId });
    expect(v[0]!.snapshot.categories.map((c) => c.slug)).toEqual(["new-arrivals", "featured", "sale"]);
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "catalogue")).toBe(true);
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "exchange_first_returns")).toBe(false);
    await provisionStoreTemplate(db, store);
    expect(await versions(store.id)).toHaveLength(1);
  });
  it("never writes rows for planned capabilities", async () => {
    const { ctx, store } = await setup("planned");
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    const rows = await db.select().from(storeCapabilities).where(eq(storeCapabilities.storeId, store.id));
    expect(rows.map((r) => r.capabilityKey)).toContain("variant_options");
    expect(rows.map((r) => r.capabilityKey)).not.toContain("exchange_first_returns");
    expect(rows.map((r) => r.capabilityKey)).not.toContain("pre_orders");
  });
  it("does not provision connected stores", async () => {
    const ctx = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, ctx, { name: "Their Site", websiteUrl: "https://shop.example.test" });
    expect(await versions(store.id)).toHaveLength(0);
    await expect(getTemplateOverview(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
    await expect(applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 0 })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("preview", () => {
  it("writes nothing and lists adds, planned items and notes", async () => {
    const { ctx, store } = await setup("prev");
    const before = { c: await cats(store.id), v: await versions(store.id), s: await settings(store.id) };
    const p = await previewTemplate(db, ctx, store.id, { templateId: APPAREL });
    expect(p).toMatchObject({ fromVersion: 1, nextVersion: 2, hasChanges: true, template: { id: APPAREL } });
    expect(p.diff.items.filter((i) => i.area === "category" && i.action === "add").map((i) => i.key)).toEqual(["women", "men", "kids", "ethnic-wear", "accessories"]);
    expect(p.diff.items.some((i) => i.area === "planned_capability" && i.key === "exchange_first_returns")).toBe(true);
    expect(p.diff.items.some((i) => i.area === "option_axis" && i.key === "size")).toBe(true);
    expect(p.diff.notes.join(" ")).toMatch(/never changed by a template/);
    expect({ c: await cats(store.id), v: await versions(store.id), s: await settings(store.id) }).toEqual(before);
    expect(await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, store.id), eq(auditLogs.action, "template.applied")))).toHaveLength(0);
  });
  it("rejects unknown templates and the base pack as a choice", async () => {
    const { ctx, store } = await setup("unk");
    await expect(previewTemplate(db, ctx, store.id, { templateId: "nope" })).rejects.toMatchObject({ code: "not_found" });
    await expect(previewTemplate(db, ctx, store.id, { templateId: "base" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("apply", () => {
  it("creates version 2, adds categories/capabilities/definitions, sets only the display flag, audits", async () => {
    const { ctx, store } = await setup("apply");
    const r = await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    expect(r.version).toBe(2);
    expect((await cats(store.id)).map((c) => c.slug).sort()).toEqual(["accessories", "ethnic-wear", "featured", "kids", "men", "new-arrivals", "sale", "women"]);
    const v = await versions(store.id);
    expect(v.map((x) => x.version)).toEqual([2, 1]);
    expect(v[0]).toMatchObject({ templateId: APPAREL, templateVersion: 1, source: "apply", mode: "additive", appliedBy: ctx.userId });
    expect(v[0]!.snapshot.optionAxes.map((a) => a.key)).toEqual(["size", "colour"]);
    expect(v[0]!.snapshot.plannedCapabilities).toContain("exchange_first_returns");
    expect(v[0]!.snapshot.capabilities).not.toContain("exchange_first_returns");
    const s = await settings(store.id);
    expect(s).toMatchObject({ taxInclusive: true, taxRateBp: 0, shippingFlatMinor: 0, freeShippingOverMinor: null, codEnabled: false, onlinePaymentEnabled: false });
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "variant_options")).toBe(true);
    const [a] = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, store.id), eq(auditLogs.action, "template.applied")));
    expect(a).toMatchObject({ actorId: ctx.userId, tenantId: ctx.tenantId });
    expect(a!.summary).toMatchObject({ templateId: APPAREL, fromVersion: 1, toVersion: 2, mode: "additive" });
    const o = await getTemplateOverview(db, ctx, store.id);
    expect(o).toMatchObject({ currentVersion: 2, activeTemplateId: APPAREL });
    expect(o.capabilities.find((c) => c.key === "exchange_first_returns")).toMatchObject({ status: "planned", enabled: false, wantedByTemplate: true });
    expect(o.capabilities.find((c) => c.key === "variant_options")).toMatchObject({ status: "available", enabled: true });
  });
  it("applying again with nothing new is rejected, and a stale preview is refused", async () => {
    const { ctx, store } = await setup("again");
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    await expect(applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 })).rejects.toMatchObject({ code: "conflict" });
    await expect(applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 2 })).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(/Nothing to change/) });
    expect(await versions(store.id)).toHaveLength(2);
  });
  it("never overwrites merchant edits: renamed, archived and merchant-created categories, edited settings", async () => {
    const { ctx, store } = await setup("edits");
    const created = await createCategory(db, ctx, store.id, { name: "Men's Wear", slug: "men" });
    const renamedFeatured = (await cats(store.id)).find((c) => c.slug === "sale")!;
    await updateCategory(db, ctx, store.id, renamedFeatured.id, { name: "Offers" });
    const kids = await createCategory(db, ctx, store.id, { name: "Kids corner", slug: "kids" });
    await archiveCategory(db, ctx, store.id, kids.id);
    await updateCommerceSettings(db, ctx, store.id, { taxInclusive: false, shippingFlatMinor: 4900 });

    const p = await previewTemplate(db, ctx, store.id, { templateId: APPAREL });
    expect(p.diff.items.find((i) => i.key === "kids")).toMatchObject({ action: "keep" });
    expect(p.diff.items.find((i) => i.key === "taxInclusive")).toMatchObject({ action: "keep" });
    expect(p.diff.items.find((i) => i.key === "men")).toBeUndefined();
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    const after = await cats(store.id);
    expect(after.find((c) => c.id === created.id)!.name).toBe("Men's Wear");
    expect(after.find((c) => c.id === renamedFeatured.id)!.name).toBe("Offers");
    expect(after.find((c) => c.id === kids.id)!.archivedAt).not.toBeNull();
    expect(after.filter((c) => c.slug === "men")).toHaveLength(1);
    const s = await settings(store.id);
    expect(s).toMatchObject({ taxInclusive: false, shippingFlatMinor: 4900 });
  });
  it("override replaces the display setting only when explicitly chosen, still never touches shipping or tax rate", async () => {
    const { ctx, store } = await setup("over");
    await updateCommerceSettings(db, ctx, store.id, { taxInclusive: false, shippingFlatMinor: 4900, taxRateBp: 500 });
    const p = await previewTemplate(db, ctx, store.id, { templateId: APPAREL, mode: "override" });
    expect(p.diff.items.find((i) => i.key === "taxInclusive")).toMatchObject({ action: "change", from: "No", to: "Yes" });
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, mode: "override", expectedVersion: 1 });
    expect(await settings(store.id)).toMatchObject({ taxInclusive: true, shippingFlatMinor: 4900, taxRateBp: 500 });
    expect((await versions(store.id))[0]).toMatchObject({ mode: "override" });
  });
  it("stores that predate versioning get Base as version 1 and the template as version 2", async () => {
    const { ctx, store } = await setup("legacy");
    await db.delete(storeConfigVersions).where(eq(storeConfigVersions.storeId, store.id));
    await db.delete(storeCapabilities).where(eq(storeCapabilities.storeId, store.id));
    const o = await getTemplateOverview(db, ctx, store.id);
    expect(o.currentVersion).toBe(0);
    expect(o.capabilities.find((c) => c.key === "catalogue")?.enabled).toBe(true);
    const p = await previewTemplate(db, ctx, store.id, { templateId: APPAREL });
    expect(p).toMatchObject({ fromVersion: 0, nextVersion: 2 });
    expect(await versions(store.id)).toHaveLength(0);
    const r = await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 0 });
    expect(r.version).toBe(2);
    expect((await versions(store.id)).map((v) => v.version)).toEqual([2, 1]);
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "orders")).toBe(true);
  });
});

describe("stores configured before a capability was built", () => {
  it("shows built core features as on, and a rollback never claims to switch them off", async () => {
    const { ctx, store } = await setup("oldcaps");
    // Same state as a store created when returns, coupons and zones were still planned.
    const late = ["returns", "coupons", "shipping_zones", "media_upload"];
    const [v1] = await versions(store.id);
    await db.update(storeConfigVersions).set({ snapshot: { ...v1!.snapshot, capabilities: v1!.snapshot.capabilities.filter((k) => !late.includes(k)) } }).where(eq(storeConfigVersions.id, v1!.id));
    await db.delete(storeCapabilities).where(and(eq(storeCapabilities.storeId, store.id), inArray(storeCapabilities.capabilityKey, late)));
    const on = async (k: string) => (await getTemplateOverview(db, ctx, store.id)).capabilities.find((c) => c.key === k)!.enabled;
    for (const k of late) expect(await on(k), k).toBe(true);
    expect(await on("size_chart")).toBe(false);

    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    expect(await on("size_chart")).toBe(true);
    await db.delete(storeCapabilities).where(and(eq(storeCapabilities.storeId, store.id), eq(storeCapabilities.capabilityKey, "size_chart")));
    expect(await on("size_chart")).toBe(true); // the active template includes it, and its form is shown

    const p = await previewRollback(db, ctx, store.id, { version: 1 });
    for (const k of late) expect(p.diff.items.find((i) => i.key === k), k).toBeUndefined();
    await rollbackToVersion(db, ctx, store.id, { version: 1, expectedVersion: 2 });
    for (const k of late) expect(await on(k), k).toBe(true);
    expect(await on("size_chart")).toBe(false);
  });
});

describe("rollback", () => {
  it("restores version 1 as a new version, archives untouched unused categories, keeps used and renamed ones", async () => {
    const { ctx, store } = await setup("rb");
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    const all = await cats(store.id);
    const men = all.find((c) => c.slug === "men")!;
    const kids = all.find((c) => c.slug === "kids")!;
    await createProduct(db, ctx, store.id, { name: "Linen Shirt", basePriceMinor: 99900, status: "active", categoryId: men.id });
    await updateCategory(db, ctx, store.id, kids.id, { name: "Children" });

    const p = await previewRollback(db, ctx, store.id, { version: 1 });
    expect(p.template.id).toBe("base");
    expect(p.diff.items.find((i) => i.key === "men")).toMatchObject({ action: "keep", reason: expect.stringMatching(/product/) });
    expect(p.diff.items.find((i) => i.key === "kids")).toMatchObject({ action: "keep" });
    const r = await rollbackToVersion(db, ctx, store.id, { version: 1, expectedVersion: 2 });
    expect(r.version).toBe(3);

    const v = await versions(store.id);
    expect(v.map((x) => x.version)).toEqual([3, 2, 1]);
    expect(v[0]).toMatchObject({ source: "rollback", mode: "rollback", rolledBackTo: 1, templateId: "base" });
    // History is untouched.
    expect(v[2]!.snapshot.templateId).toBe("base");
    expect(v[1]!.snapshot.templateId).toBe(APPAREL);

    const after = await cats(store.id);
    const bySlug = (s: string) => after.find((c) => c.slug === s)!;
    expect(bySlug("women").archivedAt).not.toBeNull();
    expect(bySlug("accessories").archivedAt).not.toBeNull();
    expect(bySlug("men").archivedAt).toBeNull();
    expect(bySlug("kids").archivedAt).toBeNull();
    expect(bySlug("kids").name).toBe("Children");
    expect(bySlug("sale").archivedAt).toBeNull();
    expect(await settings(store.id)).toMatchObject({ taxInclusive: false });
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "variant_options")).toBe(false);
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "catalogue")).toBe(true);
    const [audit] = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, store.id), eq(auditLogs.action, "template.rolled_back")));
    expect(audit!.summary).toMatchObject({ rolledBackTo: 1, toVersion: 3 });

    // And the template can be applied again afterwards (archived categories stay archived: reported as kept).
    const again = await previewTemplate(db, ctx, store.id, { templateId: APPAREL });
    expect(again.diff.items.find((i) => i.key === "women")).toMatchObject({ action: "keep" });
    expect((await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 3 })).version).toBe(4);
    expect(await isCapabilityEnabled(db, ctx.tenantId, store.id, "variant_options")).toBe(true);
  });
  it("keeps a display setting the merchant changed after the version", async () => {
    const { ctx, store } = await setup("rbset");
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    expect(await settings(store.id)).toMatchObject({ taxInclusive: true });
    // Without a merchant edit the rollback restores the default...
    const p1 = await previewRollback(db, ctx, store.id, { version: 1 });
    expect(p1.diff.items.find((i) => i.key === "taxInclusive")).toMatchObject({ action: "change" });
    // ...but after a merchant edit it is left alone.
    await updateCommerceSettings(db, ctx, store.id, { shippingFlatMinor: 100 });
    const p2 = await previewRollback(db, ctx, store.id, { version: 1 });
    expect(p2.diff.items.find((i) => i.key === "taxInclusive")).toMatchObject({ action: "keep" });
    await rollbackToVersion(db, ctx, store.id, { version: 1, expectedVersion: 2 });
    expect(await settings(store.id)).toMatchObject({ taxInclusive: true, shippingFlatMinor: 100 });
  });
  it("rejects the active version, unknown versions and stale previews", async () => {
    const { ctx, store } = await setup("rbbad");
    await applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: 1 });
    await expect(rollbackToVersion(db, ctx, store.id, { version: 2, expectedVersion: 2 })).rejects.toMatchObject({ code: "validation" });
    await expect(rollbackToVersion(db, ctx, store.id, { version: 9, expectedVersion: 2 })).rejects.toMatchObject({ code: "not_found" });
    await expect(rollbackToVersion(db, ctx, store.id, { version: 1, expectedVersion: 1 })).rejects.toMatchObject({ code: "conflict" });
    expect(await versions(store.id)).toHaveLength(2);
  });
});

describe("permissions", () => {
  it("staff and analyst cannot preview, apply or roll back; manager can; everyone with store.read can read", async () => {
    const { ctx, store } = await setup("perm");
    for (const role of ["staff", "analyst"] as const) {
      const c = asRole(ctx, role);
      await expect(previewTemplate(db, c, store.id, { templateId: APPAREL })).rejects.toMatchObject({ code: "forbidden" });
      await expect(applyTemplate(db, c, store.id, { templateId: APPAREL, expectedVersion: 1 })).rejects.toMatchObject({ code: "forbidden" });
      await expect(rollbackToVersion(db, c, store.id, { version: 1, expectedVersion: 1 })).rejects.toMatchObject({ code: "forbidden" });
      await expect(previewRollback(db, c, store.id, { version: 1 })).rejects.toMatchObject({ code: "forbidden" });
      expect((await getTemplateOverview(db, c, store.id)).currentVersion).toBe(1);
    }
    expect(await versions(store.id)).toHaveLength(1);
    expect((await applyTemplate(db, asRole(ctx, "manager"), store.id, { templateId: APPAREL, expectedVersion: 1 })).version).toBe(2);
    expect((await rollbackToVersion(db, asRole(ctx, "admin"), store.id, { version: 1, expectedVersion: 2 })).version).toBe(3);
  });
  it("validates input", async () => {
    const { ctx, store } = await setup("val");
    await expect(applyTemplate(db, ctx, store.id, { templateId: "", expectedVersion: 1 })).rejects.toMatchObject({ code: "validation" });
    await expect(applyTemplate(db, ctx, store.id, { templateId: APPAREL, expectedVersion: -1 })).rejects.toMatchObject({ code: "validation" });
    await expect(applyTemplate(db, ctx, store.id, { templateId: APPAREL, mode: "rollback" as never, expectedVersion: 1 })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("tenant isolation", () => {
  it("another tenant's store behaves like a missing one for every function", async () => {
    const a = await setup("isoA");
    const b = await setup("isoB");
    await applyTemplate(db, a.ctx, a.store.id, { templateId: APPAREL, expectedVersion: 1 });
    await expect(getTemplateOverview(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(previewTemplate(db, b.ctx, a.store.id, { templateId: APPAREL })).rejects.toMatchObject({ code: "not_found" });
    await expect(applyTemplate(db, b.ctx, a.store.id, { templateId: APPAREL, expectedVersion: 2 })).rejects.toMatchObject({ code: "not_found" });
    await expect(previewRollback(db, b.ctx, a.store.id, { version: 1 })).rejects.toMatchObject({ code: "not_found" });
    await expect(rollbackToVersion(db, b.ctx, a.store.id, { version: 1, expectedVersion: 2 })).rejects.toMatchObject({ code: "not_found" });
    // B's own store is unaffected and B cannot use A's version numbers.
    expect(await versions(b.store.id)).toHaveLength(1);
    expect(await isCapabilityEnabled(db, b.ctx.tenantId, a.store.id, "variant_options")).toBe(false);
    expect(await isCapabilityEnabled(db, a.ctx.tenantId, a.store.id, "variant_options")).toBe(true);
    expect((await getTemplateOverview(db, b.ctx, b.store.id)).history.map((h) => h.version)).toEqual([1]);
  });
  it("the database refuses rows whose tenant and store do not match (composite FK)", async () => {
    const a = await setup("fkA");
    const b = await setup("fkB");
    await expect(
      db.insert(storeCapabilities).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, capabilityKey: "catalogue", enabled: true }),
    ).rejects.toThrow();
    await expect(
      db.insert(storeConfigVersions).values({
        tenantId: b.ctx.tenantId,
        storeId: a.store.id,
        version: 99,
        templateId: "base",
        templateVersion: 1,
        source: "apply",
        mode: "additive",
        snapshot: (await versions(a.store.id))[0]!.snapshot,
        diff: { mode: "additive", items: [], unchanged: 0, notes: [] },
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(storeConfigVersions).values({
        tenantId: a.ctx.tenantId,
        storeId: a.store.id,
        version: 1,
        templateId: "base",
        templateVersion: 1,
        source: "apply",
        mode: "additive",
        snapshot: (await versions(a.store.id))[0]!.snapshot,
        diff: { mode: "additive", items: [], unchanged: 0, notes: [] },
      }),
    ).rejects.toThrow();
  });
});
