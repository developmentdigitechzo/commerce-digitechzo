import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, storeHomeDesigns, storeHomeVersions, type Role, type Store } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { createCategory, createProduct, createVariant } from "@/server/modules/catalogue";
import { updateStorePage } from "@/server/modules/storefront-admin";
import {
  composeHomeDraft,
  getHomeDesignAdminView,
  getPreviewHome,
  getPublishedHome,
  listVersionNumbers,
  publishHome,
  rollbackHome,
  saveHomeDraft,
} from "@/server/modules/home-design";
import { loadHomeData } from "@/server/modules/home-data";
import { getPack } from "@/lib/design/registry";
import type { HomeConfig } from "@/lib/design/types";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Wear", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "hd") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  return { ctx, store };
}
type Ctx = Awaited<ReturnType<typeof setup>>["ctx"];
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });

async function sellable(ctx: Ctx, store: Store, name: string, categoryId: string | null = null, options: Record<string, string> = {}) {
  const p = await createProduct(db, ctx, store.id, { name, basePriceMinor: 49900, status: "active", categoryId });
  await createVariant(db, ctx, store.id, p.id, { sku: `${name.replace(/\W/g, "").toUpperCase()}-1`, title: "Default", initialStock: 10, trackStock: true, optionValues: options });
  return p;
}

async function seeded(label: string) {
  const { ctx, store } = await setup(label);
  const cat = await createCategory(db, ctx, store.id, { name: "Kurtas" });
  const kurta = await sellable(ctx, store, "Linen Kurta", cat.id, { Colour: "Blue", Size: "M" });
  await sellable(ctx, store, "Cotton Kurta", cat.id, { Colour: "Red", Size: "S" });
  await sellable(ctx, store, "Silk Kurta", cat.id);
  return { ctx, store, kurta };
}

const edit = (c: HomeConfig, key: string, f: (s: HomeConfig["sections"][number]) => HomeConfig["sections"][number]): HomeConfig => ({ ...c, sections: c.sections.map((s) => (s.key === key ? f(s) : s)) });
const headlineOf = (c: HomeConfig | undefined) => c?.sections.find((s) => s.key === "hero")?.content.headline;

describe("homepage design: draft versus published", () => {
  it("composes a draft from real data and keeps it private until published", async () => {
    const { ctx, store } = await seeded("dv");
    expect(await getPublishedHome(db, store)).toBeNull();
    expect(await getPreviewHome(db, store)).toBeNull();
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    expect(draft.packId).toBe("apparel-fashion");
    expect(draft.sections.find((s) => s.key === "featured_products")!.visible).toBe(true);
    expect(draft.sections.find((s) => s.key === "best_sellers")!.visible).toBe(false);
    // Draft exists for the merchant preview only.
    expect(await getPublishedHome(db, store)).toBeNull();
    expect((await getPreviewHome(db, store))?.config.packId).toBe("apparel-fashion");

    const saved = await saveHomeDraft(db, ctx, store.id, edit(draft, "hero", (s) => ({ ...s, content: { ...s.content, headline: "Draft headline" } })));
    expect(headlineOf(saved)).toBe("Draft headline");
    expect(await getPublishedHome(db, store)).toBeNull();

    const { version } = await publishHome(db, ctx, store.id);
    expect(version).toBe(1);
    expect(headlineOf((await getPublishedHome(db, store))?.config)).toBe("Draft headline");

    // Editing again changes the draft and the preview, never what shoppers see.
    await saveHomeDraft(db, ctx, store.id, edit(saved, "hero", (s) => ({ ...s, content: { ...s.content, headline: "Second draft" } })));
    expect(headlineOf((await getPublishedHome(db, store))?.config)).toBe("Draft headline");
    expect(headlineOf((await getPreviewHome(db, store))?.config)).toBe("Second draft");
    const view = await getHomeDesignAdminView(db, ctx, store.id);
    expect(view.unpublishedChanges).toBe(true);
    expect(view.published?.version).toBe(1);
  });

  it("refuses to publish an unchanged draft and a store with no draft", async () => {
    const { ctx, store } = await seeded("nochange");
    await expect(publishHome(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
    await composeHomeDraft(db, ctx, store.id, "general-retail");
    await publishHome(db, ctx, store.id);
    await expect(publishHome(db, ctx, store.id)).rejects.toMatchObject({ code: "conflict" });
    expect((await getHomeDesignAdminView(db, ctx, store.id)).unpublishedChanges).toBe(false);
  });

  it("validates on the server: unsafe links, HTML, unknown variants and foreign or missing references", async () => {
    const { ctx, store, kurta } = await seeded("val");
    const other = await seeded("val-other");
    const foreign = await sellable(other.ctx, other.store, "Foreign Dress");
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    const tryHero = (content: Record<string, unknown>, variant?: string) => saveHomeDraft(db, ctx, store.id, edit(draft, "hero", (s) => ({ ...s, ...(variant ? { variant } : {}), content })));
    await expect(tryHero({ headline: "Hi", ctaLabel: "Go", ctaHref: "javascript:alert(1)" })).rejects.toMatchObject({ code: "validation" });
    await expect(tryHero({ headline: "<b>x</b>" })).rejects.toMatchObject({ code: "validation" });
    await expect(tryHero({ headline: "Hi" }, "carousel")).rejects.toMatchObject({ code: "validation" });
    // A button may not lead to a page that is not published, a product that does not exist or another store's product.
    await expect(tryHero({ ctaLabel: "Go", ctaHref: "/pages/returns" })).rejects.toMatchObject({ fieldErrors: { "sections.0.ctaHref": expect.stringMatching(/not published/) } });
    await expect(tryHero({ ctaLabel: "Go", ctaHref: "/products/ghost" })).rejects.toMatchObject({ code: "validation" });
    await expect(tryHero({ ctaLabel: "Go", ctaHref: `/products/${foreign.slug}` })).rejects.toMatchObject({ code: "validation" });
    await expect(tryHero({ ctaLabel: "Go", ctaHref: "/shop?category=nope" })).rejects.toMatchObject({ code: "validation" });
    // Chosen products must be this store's visible products.
    const featured = (slugs: string[]) => saveHomeDraft(db, ctx, store.id, edit(draft, "featured_products", (s) => ({ ...s, content: { ...s.content, productSlugs: slugs } })));
    await expect(featured([foreign.slug])).rejects.toMatchObject({ fieldErrors: { "sections.2.productSlugs": expect.any(String) } });
    await expect(featured(["ghost"])).rejects.toMatchObject({ code: "validation" });
    await expect(featured([kurta.slug])).resolves.toBeTruthy();
    // Good destinations are accepted.
    await expect(tryHero({ ctaLabel: "Go", ctaHref: `/products/${kurta.slug}` })).resolves.toBeTruthy();
    await expect(tryHero({ ctaLabel: "Go", ctaHref: "/shop?category=kurtas" })).resolves.toBeTruthy();
    await expect(tryHero({ ctaLabel: "Go", ctaHref: "https://example.com/sale" })).resolves.toBeTruthy();
  });

  it("an archived product chosen earlier blocks publishing until fixed", async () => {
    const { ctx, store, kurta } = await seeded("arch");
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    await saveHomeDraft(db, ctx, store.id, edit(draft, "featured_products", (s) => ({ ...s, content: { ...s.content, productSlugs: [kurta.slug] } })));
    const { archiveProduct } = await import("@/server/modules/catalogue");
    await archiveProduct(db, ctx, store.id, kurta.id);
    await expect(publishHome(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
  });
});

describe("homepage design: permissions", () => {
  it("manager can edit the draft but not publish or roll back; staff and analyst can do neither", async () => {
    const { ctx, store } = await seeded("perm");
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    const manager = asRole(ctx, "manager");
    await expect(saveHomeDraft(db, manager, store.id, draft)).resolves.toBeTruthy();
    await expect(composeHomeDraft(db, manager, store.id, "general-retail")).resolves.toBeTruthy();
    await expect(publishHome(db, manager, store.id)).rejects.toMatchObject({ code: "forbidden" });
    await publishHome(db, asRole(ctx, "admin"), store.id);
    await expect(rollbackHome(db, manager, store.id, 1)).rejects.toMatchObject({ code: "forbidden" });
    for (const role of ["staff", "analyst"] as const) {
      const c = asRole(ctx, role);
      await expect(getHomeDesignAdminView(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(composeHomeDraft(db, c, store.id, "apparel-fashion")).rejects.toMatchObject({ code: "forbidden" });
      await expect(saveHomeDraft(db, c, store.id, draft)).rejects.toMatchObject({ code: "forbidden" });
      await expect(publishHome(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(rollbackHome(db, c, store.id, 1)).rejects.toMatchObject({ code: "forbidden" });
    }
    expect((await getHomeDesignAdminView(db, manager, store.id)).canPublish).toBe(false);
  });

  it("connected (non-native) stores have no storefront design", async () => {
    const ctx = await makeTenant(db, "conn");
    const { connectCustomStore } = await import("@/server/modules/integrations");
    const r = await connectCustomStore(db, ctx, { name: "My Site", websiteUrl: "https://example.com" });
    await expect(composeHomeDraft(db, ctx, r.store.id, "apparel-fashion")).rejects.toMatchObject({ code: "validation" });
  });
});

describe("homepage design: versions and rollback", () => {
  it("rolls back by publishing the old config as a new version, resetting the draft, and never rewriting history", async () => {
    const { ctx, store } = await seeded("rb");
    let draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    draft = await saveHomeDraft(db, ctx, store.id, edit(draft, "hero", (s) => ({ ...s, content: { ...s.content, headline: "One" } })));
    expect((await publishHome(db, ctx, store.id)).version).toBe(1);
    draft = await saveHomeDraft(db, ctx, store.id, edit(draft, "hero", (s) => ({ ...s, variant: "fullbleed", content: { ...s.content, headline: "Two" } })));
    expect((await publishHome(db, ctx, store.id)).version).toBe(2);
    expect(headlineOf((await getPublishedHome(db, store))?.config)).toBe("Two");
    // Unpublished edits exist too; rollback resets the draft to the restored version.
    await saveHomeDraft(db, ctx, store.id, edit(draft, "hero", (s) => ({ ...s, content: { ...s.content, headline: "Three (draft)" } })));

    const r = await rollbackHome(db, ctx, store.id, 1);
    expect(r.version).toBe(3);
    const live = await getPublishedHome(db, store);
    expect(headlineOf(live?.config)).toBe("One");
    expect(live?.version).toBe(3);
    expect(headlineOf((await getPreviewHome(db, store))?.config)).toBe("One");

    const rows = await db.select().from(storeHomeVersions).where(eq(storeHomeVersions.storeId, store.id)).orderBy(storeHomeVersions.version);
    expect(rows.map((v) => [v.version, v.action, v.restoredFrom])).toEqual([[1, "publish", null], [2, "publish", null], [3, "rollback", 1]]);
    // Old versions are untouched.
    expect(headlineOf(rows[1]!.config)).toBe("Two");
    expect(await listVersionNumbers(db, ctx, store.id)).toEqual([1, 2, 3]);
    const view = await getHomeDesignAdminView(db, ctx, store.id);
    expect(view.versions.filter((v) => v.isLive).map((v) => v.version)).toEqual([3]);
    expect(view.unpublishedChanges).toBe(false);
    await expect(rollbackHome(db, ctx, store.id, 99)).rejects.toMatchObject({ code: "not_found" });
    await expect(rollbackHome(db, ctx, store.id, 0)).rejects.toMatchObject({ code: "not_found" });
  });

  it("concurrent publishes get distinct version numbers", async () => {
    const { ctx, store } = await seeded("conc");
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    await saveHomeDraft(db, ctx, store.id, draft);
    const results = await Promise.allSettled([publishHome(db, ctx, store.id), publishHome(db, ctx, store.id)]);
    const versions = (await db.select({ v: storeHomeVersions.version }).from(storeHomeVersions).where(eq(storeHomeVersions.storeId, store.id))).map((r) => r.v);
    expect(new Set(versions).size).toBe(versions.length);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  });

  it("writes audit entries for draft, publish and rollback", async () => {
    const { ctx, store } = await seeded("aud");
    const draft = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    await saveHomeDraft(db, ctx, store.id, draft);
    await publishHome(db, ctx, store.id);
    await rollbackHome(db, ctx, store.id, 1);
    const actions = (await db.select().from(auditLogs).where(eq(auditLogs.storeId, store.id))).map((a) => a.action);
    for (const a of ["storefront.home_draft_composed", "storefront.home_draft_saved", "storefront.home_published", "storefront.home_rolled_back"]) expect(actions).toContain(a);
    const [pub] = await db.select().from(auditLogs).where(and(eq(auditLogs.storeId, store.id), eq(auditLogs.action, "storefront.home_published")));
    expect(pub!.actorId).toBe(ctx.userId);
    expect(JSON.stringify(pub!.summary)).not.toMatch(/headline|password|token/i);
  });
});

describe("homepage design: tenant isolation", () => {
  it("another tenant cannot read, edit, publish or roll back; their store id is treated as missing", async () => {
    const a = await seeded("iso-a");
    const b = await seeded("iso-b");
    const draft = await composeHomeDraft(db, a.ctx, a.store.id, "apparel-fashion");
    await publishHome(db, a.ctx, a.store.id);
    await expect(getHomeDesignAdminView(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(composeHomeDraft(db, b.ctx, a.store.id, "general-retail")).rejects.toMatchObject({ code: "not_found" });
    await expect(saveHomeDraft(db, b.ctx, a.store.id, draft)).rejects.toMatchObject({ code: "not_found" });
    await expect(publishHome(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(rollbackHome(db, b.ctx, a.store.id, 1)).rejects.toMatchObject({ code: "not_found" });
    // A tenant-scoped reader given the wrong tenant finds nothing, even with the right store id.
    expect(await getPublishedHome(db, { id: a.store.id, tenantId: b.ctx.tenantId })).toBeNull();
    expect(await getPreviewHome(db, { id: a.store.id, tenantId: b.ctx.tenantId })).toBeNull();
    // B's own store is untouched by A's design.
    expect(await getPublishedHome(db, b.store)).toBeNull();
    expect((await getHomeDesignAdminView(db, b.ctx, b.store.id)).hasDraft).toBe(false);
  });

  it("the database refuses design rows whose tenant and store do not belong together", async () => {
    const a = await seeded("fk-a");
    const b = await seeded("fk-b");
    const draft = await composeHomeDraft(db, a.ctx, a.store.id, "apparel-fashion");
    await expect(db.insert(storeHomeDesigns).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, packId: "x", draft })).rejects.toThrow();
    await expect(db.insert(storeHomeVersions).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, version: 1, packId: "x", packVersion: 1, config: draft, action: "publish" })).rejects.toThrow();
    await expect(db.insert(storeHomeVersions).values({ tenantId: a.ctx.tenantId, storeId: a.store.id, version: 1, packId: "x", packVersion: 1, config: draft, action: "other" })).rejects.toThrow();
  });

  it("chosen references cannot reach into another tenant's catalogue", async () => {
    const a = await seeded("ref-a");
    const b = await seeded("ref-b");
    const foreign = await sellable(b.ctx, b.store, "Foreign Dress");
    const draft = await composeHomeDraft(db, a.ctx, a.store.id, "apparel-fashion");
    await expect(saveHomeDraft(db, a.ctx, a.store.id, edit(draft, "featured_products", (s) => ({ ...s, content: { ...s.content, productSlugs: [foreign.slug] } })))).rejects.toMatchObject({ code: "validation" });
  });
});

describe("homepage data is real and bounded", () => {
  it("loads categories, new arrivals, chosen products, colours and sizes; best sellers need orders; trust needs real settings", async () => {
    const { ctx, store, kurta } = await seeded("data");
    const pack = getPack("apparel-fashion")!;
    const empty = await loadHomeData(db, store, pack, null);
    expect(empty.latest.length).toBe(3);
    expect(empty.categories.map((c) => c.slug)).toEqual(["kurtas"]);
    expect(empty.newArrivals.length).toBe(3);
    expect(empty.bestSellers).toEqual([]);
    expect(empty.trustFacts).toEqual([]);
    expect(empty.extras[kurta.slug]).toMatchObject({ colours: ["Blue"], sizes: ["M"], isNew: true });

    const config = await composeHomeDraft(db, ctx, store.id, "apparel-fashion");
    const withPick = edit(config, "featured_products", (s) => ({ ...s, content: { ...s.content, productSlugs: [kurta.slug] } }));
    const data = await loadHomeData(db, store, pack, withPick);
    expect(Object.keys(data.chosen)).toEqual([kurta.slug]);
    expect(data.byCategory["kurtas"]?.length).toBe(3);

    // A published returns page becomes a real assurance fact; unpublished template pages do not.
    const view = await getHomeDesignAdminView(db, ctx, store.id);
    expect(view.pages).toEqual([]);
    const { getStorefrontAdminView } = await import("@/server/modules/storefront-admin");
    const returns = (await getStorefrontAdminView(db, ctx, store.id)).pages.find((p) => p.slug === "returns")!;
    await updateStorePage(db, ctx, store.id, returns.id, { title: "Returns", body: "Returns within 7 days if unworn.", published: true });
    const after = await loadHomeData(db, store, pack, null);
    expect(after.trustFacts).toEqual([{ id: "returns", label: "Read our returns policy", href: "/pages/returns" }]);
    // And a button may now point to it.
    await expect(saveHomeDraft(db, ctx, store.id, edit(config, "hero", (s) => ({ ...s, content: { ctaLabel: "Returns", ctaHref: "/pages/returns" } })))).resolves.toBeTruthy();
  });

  it("reads are bounded for a large catalogue (at most 24 latest products)", async () => {
    const { ctx, store } = await seeded("big");
    for (let i = 0; i < 30; i++) await sellable(ctx, store, `Item ${i}`);
    const data = await loadHomeData(db, store, getPack("apparel-fashion")!, null);
    expect(data.latest.length).toBeLessThanOrEqual(24);
  });
});
