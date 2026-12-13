import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, categories, storePages, storeThemes, type Role, type Store } from "@/server/db/schema";
import { createNativeStore, getPublicStoreBySlug } from "@/server/modules/stores";
import { adjustStock, archiveCategory, archiveProduct, archiveVariant, createCategory, createProduct, createVariant, updateProduct } from "@/server/modules/catalogue";
import { connectCustomStore } from "@/server/modules/integrations";
import {
  getPublicPage,
  getPublicProduct,
  getPublicTheme,
  listPublicCategories,
  listPublicPages,
  listPublicProducts,
} from "@/server/modules/storefront";
import { getStorefrontAdminView, reapplyStorefrontDefaults, updateStorePage, updateStorefrontTheme } from "@/server/modules/storefront-admin";
import { DEFAULT_PAGES, provisionStoreTemplate } from "@/server/modules/store-template";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "sf") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  return { ctx, store };
}
type Ctx = Awaited<ReturnType<typeof setup>>["ctx"];
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });

/** Active product with one priced variant and stock. */
async function sellable(ctx: Ctx, store: Store, name: string, opts: { price?: number; stock?: number; categoryId?: string | null; sku?: string; track?: boolean } = {}) {
  const p = await createProduct(db, ctx, store.id, { name, basePriceMinor: opts.price ?? 49900, status: "active", categoryId: opts.categoryId ?? null });
  const { variant: v } = await createVariant(db, ctx, store.id, p.id, {
    sku: opts.sku ?? `${name.replace(/\W/g, "").toUpperCase()}-1`,
    title: "Default",
    initialStock: opts.stock ?? 10,
    trackStock: opts.track ?? true,
  });
  return { p, v };
}

describe("store template provisioning (T1)", () => {
  it("creates theme, default categories and unpublished placeholder pages with the store", async () => {
    const { store } = await setup("prov");
    const [theme] = await db.select().from(storeThemes).where(eq(storeThemes.storeId, store.id));
    expect(theme).toMatchObject({ preset: "classic", tagline: "", announcement: "" });
    expect(theme!.sections).toHaveLength(3);
    const cats = await db.select().from(categories).where(eq(categories.storeId, store.id));
    expect(cats.map((c) => c.name).sort()).toEqual(["Featured", "New arrivals", "Sale"]);
    const pages = await db.select().from(storePages).where(eq(storePages.storeId, store.id));
    expect(pages.map((p) => p.slug).sort()).toEqual(DEFAULT_PAGES.map((p) => p.slug).sort());
    for (const p of pages) {
      expect(p.published).toBe(false);
      expect(p.body).toContain("[TEMPLATE]");
      expect(p.body.toLowerCase()).toContain("your own legal or tax advisor");
    }
    // Template text must not claim compliance.
    expect(pages.map((p) => p.body).join(" ")).not.toMatch(/\b(GDPR|CCPA|compliant|certified)\b/i);
  });

  it("is idempotent and re-apply only restores what is missing, never overwriting edits", async () => {
    const { ctx, store } = await setup("idem");
    const again = await provisionStoreTemplate(db, store);
    expect(again).toEqual({ theme: false, categories: 0, pages: 0 });
    await updateStorefrontTheme(db, ctx, store.id, { preset: "plum-boutique", tagline: "Hello", announcement: "", sections: [{ key: "product_grid", visible: true }] });
    // Simulate a store created before the template existed.
    await db.delete(storePages).where(and(eq(storePages.storeId, store.id), eq(storePages.slug, "terms")));
    await db.delete(storeThemes).where(eq(storeThemes.storeId, store.id));
    const r = await reapplyStorefrontDefaults(db, ctx, store.id);
    expect(r).toMatchObject({ theme: true, pages: 1, categories: 0 });
    expect(await reapplyStorefrontDefaults(db, ctx, store.id)).toEqual({ theme: false, categories: 0, pages: 0 });
    // A category the merchant archived is not resurrected.
    const [sale] = await db.select().from(categories).where(and(eq(categories.storeId, store.id), eq(categories.slug, "sale")));
    await archiveCategory(db, ctx, store.id, sale!.id);
    expect((await reapplyStorefrontDefaults(db, ctx, store.id)).categories).toBe(0);
  });

  it("connected stores are not provisioned", async () => {
    const ctx = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, ctx, { name: "Their Site", websiteUrl: "https://shop.example.test" });
    expect(await provisionStoreTemplate(db, store)).toEqual({ theme: false, categories: 0, pages: 0 });
    expect(await db.select().from(storeThemes).where(eq(storeThemes.storeId, store.id))).toHaveLength(0);
  });
});

describe("public storefront reads", () => {
  it("slug lookup is case-insensitive; unknown and connected-mode slugs are null", async () => {
    const { store } = await setup("slug");
    expect((await getPublicStoreBySlug(db, store.slug!.toUpperCase()))?.id).toBe(store.id);
    expect(await getPublicStoreBySlug(db, "no-such-store-xyz")).toBeNull();
    const ctx = await makeTenant(db, "slugc");
    const { store: c } = await connectCustomStore(db, ctx, { name: "Connected One", websiteUrl: "https://c.example.test" });
    expect(c.slug ?? "").toBeFalsy();
  });

  it("shows only active products with a sellable variant; draft, archived and other stores' products never leak", async () => {
    const a = await setup("visA");
    const b = await setup("visB");
    await sellable(a.ctx, a.store, "Visible Scarf");
    await sellable(b.ctx, b.store, "Foreign Shawl");
    const draft = await createProduct(db, a.ctx, a.store.id, { name: "Draft Thing", basePriceMinor: 100, status: "draft" });
    await createVariant(db, a.ctx, a.store.id, draft.id, { sku: "DRAFT-1", title: "d", initialStock: 1 });
    const { p: gone } = await sellable(a.ctx, a.store, "Archived Cape");
    await archiveProduct(db, a.ctx, a.store.id, gone.id);
    await createProduct(db, a.ctx, a.store.id, { name: "No Variant", basePriceMinor: 100, status: "active" });
    const { p: allArchived, v: av } = await sellable(a.ctx, a.store, "Variantless Now");
    await archiveVariant(db, a.ctx, a.store.id, av.id);
    const free = await createProduct(db, a.ctx, a.store.id, { name: "Free Price", basePriceMinor: 0, status: "active" });
    await createVariant(db, a.ctx, a.store.id, free.id, { sku: "FREE-1", title: "f", initialStock: 1 });

    const res = await listPublicProducts(db, a.store);
    expect(res.items.map((i) => i.name)).toEqual(["Visible Scarf"]);
    expect(res.total).toBe(1);
    expect(await getPublicProduct(db, a.store, "draft-thing")).toBeNull();
    expect(await getPublicProduct(db, a.store, "archived-cape")).toBeNull();
    expect(await getPublicProduct(db, a.store, "no-variant")).toBeNull();
    expect(await getPublicProduct(db, a.store, allArchived.slug)).toBeNull();
    expect(await getPublicProduct(db, a.store, "foreign-shawl")).toBeNull();
    // Same slug in another store resolves only inside its own store.
    expect((await getPublicProduct(db, b.store, "FOREIGN-SHAWL"))?.name).toBe("Foreign Shawl");
    // Crossing tenant/store pairs returns nothing.
    expect((await listPublicProducts(db, { id: a.store.id, tenantId: b.ctx.tenantId })).items).toEqual([]);
  });

  it("public DTO exposes no internal ids, SKUs or counts beyond the stock label", async () => {
    const { ctx, store } = await setup("dto");
    await sellable(ctx, store, "Plain Tee", { stock: 3 });
    const list = await listPublicProducts(db, store);
    const detail = await getPublicProduct(db, store, "plain-tee");
    const json = JSON.stringify({ list, detail });
    for (const forbidden of [store.id, store.tenantId, "PLAINTEE-1", "tenantId", "storeId", "onHand", "sku", "cost"]) expect(json).not.toContain(forbidden);
    expect(detail!.variants[0]).toHaveProperty("id");
  });

  it("stock labels: In stock, Only N left (<=5), Sold out; untracked and backorder are In stock", async () => {
    const { ctx, store } = await setup("stock");
    const { v: vLow } = await sellable(ctx, store, "Low Stock", { stock: 3 });
    await sellable(ctx, store, "Plenty", { stock: 6 });
    const { v: vOut } = await sellable(ctx, store, "Out Item", { stock: 2 });
    await adjustStock(db, ctx, store.id, vOut.id, { delta: -2, reason: "sold" });
    await sellable(ctx, store, "Untracked", { stock: 0, track: false });
    const by = Object.fromEntries((await listPublicProducts(db, store)).items.map((i) => [i.name, i]));
    expect(by["Low Stock"]).toMatchObject({ availability: "low_stock", stockLabel: "Only 3 left" });
    expect(by["Plenty"]).toMatchObject({ availability: "in_stock", stockLabel: "In stock" });
    expect(by["Out Item"]).toMatchObject({ availability: "sold_out", stockLabel: "Sold out" });
    expect(by["Untracked"]).toMatchObject({ availability: "in_stock", stockLabel: "In stock" });
    expect(vLow.id).toBeTruthy();
  });

  it("variant prices: card shows lowest price with a range flag; detail lists sellable variants only", async () => {
    const { ctx, store } = await setup("var");
    const p = await createProduct(db, ctx, store.id, { name: "Tiered", basePriceMinor: 1000, status: "active" });
    await createVariant(db, ctx, store.id, p.id, { sku: "T-S", title: "Small", initialStock: 5 });
    await createVariant(db, ctx, store.id, p.id, { sku: "T-L", title: "Large", priceOverrideMinor: 1500, initialStock: 5 });
    const { variant: old } = await createVariant(db, ctx, store.id, p.id, { sku: "T-X", title: "Retired", initialStock: 5 });
    await archiveVariant(db, ctx, store.id, old.id);
    const [card] = (await listPublicProducts(db, store)).items;
    expect(card).toMatchObject({ priceMinor: 1000, hasPriceRange: true, currency: "INR" });
    const d = await getPublicProduct(db, store, "tiered");
    expect(d!.variants.map((v) => v.title)).toEqual(["Small", "Large"]);
    expect([d!.priceMinor, d!.maxPriceMinor]).toEqual([1000, 1500]);
  });

  it("search escapes LIKE wildcards; category filter, sort and pagination are bounded", async () => {
    const { ctx, store } = await setup("page");
    const cat = await createCategory(db, ctx, store.id, { name: "Scarves" });
    for (let i = 1; i <= 7; i++) await sellable(ctx, store, `Item ${String(i).padStart(2, "0")}`, { price: i * 100, categoryId: i % 2 ? cat.id : null, sku: `P${i}` });
    await sellable(ctx, store, "100% Cotton", { sku: "COT" });
    await sellable(ctx, store, "Under_score", { sku: "UND" });

    expect((await listPublicProducts(db, store, { q: "%" })).items.map((i) => i.name)).toEqual(["100% Cotton"]);
    expect((await listPublicProducts(db, store, { q: "_" })).items.map((i) => i.name)).toEqual(["Under_score"]);
    expect((await listPublicProducts(db, store, { q: "\\" })).total).toBe(0);
    expect((await listPublicProducts(db, store, { q: "item 0" })).total).toBe(7);
    expect((await listPublicProducts(db, store, { q: "x".repeat(500) })).total).toBe(0);

    const scarves = await listPublicProducts(db, store, { category: "SCARVES" });
    expect(scarves.total).toBe(4);
    expect(scarves.items.every((i) => i.category?.slug === "scarves")).toBe(true);
    expect((await listPublicProducts(db, store, { category: "does-not-exist" })).total).toBe(0);

    const p1 = await listPublicProducts(db, store, { pageSize: 4, page: 1, sort: "price_asc", q: "Item" });
    const p2 = await listPublicProducts(db, store, { pageSize: 4, page: 2, sort: "price_asc", q: "Item" });
    expect(p1.items.map((i) => i.priceMinor)).toEqual([100, 200, 300, 400]);
    expect(p2.items.map((i) => i.priceMinor)).toEqual([500, 600, 700]);
    expect(p1.totalPages).toBe(2);
    expect((await listPublicProducts(db, store, { pageSize: 4, page: 99 })).items).toEqual([]);
    expect((await listPublicProducts(db, store, { pageSize: 10_000 })).pageSize).toBe(48);
    expect((await listPublicProducts(db, store, { pageSize: -5, page: -3 }))).toMatchObject({ pageSize: 1, page: 1 });
    expect((await listPublicProducts(db, store, { sort: "price_desc" })).items[0]!.priceMinor).toBeGreaterThanOrEqual(49900);
  });

  it("public categories list only non-archived categories that have visible products", async () => {
    const { ctx, store } = await setup("cats");
    const cat = await createCategory(db, ctx, store.id, { name: "Shawls" });
    expect(await listPublicCategories(db, store)).toEqual([]); // defaults are empty: not advertised
    const { p } = await sellable(ctx, store, "Wrap", { categoryId: cat.id });
    expect(await listPublicCategories(db, store)).toEqual([{ slug: "shawls", name: "Shawls", productCount: 1 }]);
    await updateProduct(db, ctx, store.id, p.id, { status: "draft" });
    expect(await listPublicCategories(db, store)).toEqual([]);
  });

  it("theme defaults apply when no row exists; only published pages are public", async () => {
    const { ctx, store } = await setup("pub");
    await db.delete(storeThemes).where(eq(storeThemes.storeId, store.id));
    expect(await getPublicTheme(db, store)).toMatchObject({ preset: "classic", tagline: "" });
    expect(await listPublicPages(db, store)).toEqual([]);
    expect(await getPublicPage(db, store, "about")).toBeNull();
    const view = await getStorefrontAdminView(db, ctx, store.id);
    const about = view.pages.find((p) => p.slug === "about")!;
    await updateStorePage(db, ctx, store.id, about.id, { title: "About us", body: "We make scarves.\n\n# Care\n- Wash cold", published: true });
    expect((await listPublicPages(db, store)).map((p) => p.slug)).toEqual(["about"]);
    expect((await getPublicPage(db, store, "ABOUT"))?.body).toContain("We make scarves");
  });
});

describe("storefront admin: validation, audit, isolation, roles", () => {
  it("validates theme input and writes an audit row", async () => {
    const { ctx, store } = await setup("adm");
    await expect(updateStorefrontTheme(db, ctx, store.id, { preset: "neon" as never, tagline: "", announcement: "", sections: [] })).rejects.toMatchObject({ code: "validation" });
    await expect(updateStorefrontTheme(db, ctx, store.id, { preset: "classic", tagline: "x".repeat(121), announcement: "", sections: [] })).rejects.toMatchObject({ code: "validation" });
    await expect(updateStorefrontTheme(db, ctx, store.id, { preset: "classic", tagline: "a\nb", announcement: "", sections: [] })).rejects.toMatchObject({ code: "validation" });
    await expect(
      updateStorefrontTheme(db, ctx, store.id, { preset: "classic", tagline: "", announcement: "", sections: [{ key: "product_grid", visible: true }, { key: "product_grid", visible: false }] }),
    ).rejects.toMatchObject({ code: "validation" });
    const t = await updateStorefrontTheme(db, ctx, store.id, {
      preset: "heritage-rani",
      tagline: "Woven with care",
      announcement: "Free gift wrap",
      sections: [{ key: "product_grid", visible: true }, { key: "featured_categories", visible: false }],
    });
    expect(t.sections.map((s) => s.key)).toEqual(["product_grid", "featured_categories", "about_teaser"]);
    expect(await getPublicTheme(db, store)).toMatchObject({ preset: "heritage-rani", tagline: "Woven with care", announcement: "Free gift wrap" });
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.action, "storefront.theme_updated")));
    expect(logs).toHaveLength(1);
  });

  it("refuses to publish a page that still contains the TEMPLATE placeholder, and stores text verbatim (no HTML processing)", async () => {
    const { ctx, store } = await setup("tpl");
    const { pages } = await getStorefrontAdminView(db, ctx, store.id);
    const returns = pages.find((p) => p.slug === "returns")!;
    await expect(updateStorePage(db, ctx, store.id, returns.id, { title: returns.title, body: returns.body, published: true })).rejects.toMatchObject({
      code: "validation",
      fieldErrors: { body: expect.stringContaining("placeholder") },
    });
    const saved = await updateStorePage(db, ctx, store.id, returns.id, { title: "Returns", body: "<img src=x onerror=alert(1)>", published: true });
    expect(saved.body).toBe("<img src=x onerror=alert(1)>");
    await expect(updateStorePage(db, ctx, store.id, returns.id, { title: "R", body: "ok", published: false })).rejects.toMatchObject({ code: "validation" });
    await expect(updateStorePage(db, ctx, store.id, returns.id, { title: "Returns", body: "x".repeat(20_001), published: false })).rejects.toMatchObject({ code: "validation" });
    await expect(updateStorePage(db, ctx, store.id, "not-a-uuid", { title: "Returns", body: "", published: false })).rejects.toMatchObject({ code: "not_found" });
  });

  it("another tenant's store or page id behaves exactly like a missing one", async () => {
    const a = await setup("isoA");
    const b = await setup("isoB");
    const aPage = (await getStorefrontAdminView(db, a.ctx, a.store.id)).pages[0]!;
    const theme = { preset: "classic" as const, tagline: "pwned", announcement: "", sections: [] };
    await expect(getStorefrontAdminView(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateStorefrontTheme(db, b.ctx, a.store.id, theme)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateStorePage(db, b.ctx, a.store.id, aPage.id, { title: "Hacked", body: "x", published: false })).rejects.toMatchObject({ code: "not_found" });
    await expect(reapplyStorefrontDefaults(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    // Own store + foreign page id: not found, and nothing changed.
    await expect(updateStorePage(db, b.ctx, b.store.id, aPage.id, { title: "Hacked", body: "x", published: false })).rejects.toMatchObject({ code: "not_found" });
    const [still] = await db.select().from(storePages).where(eq(storePages.id, aPage.id));
    expect(still!.title).toBe(aPage.title);
    expect((await getPublicTheme(db, a.store)).tagline).toBe("");
  });

  it("role matrix: owner/admin/manager manage; staff and analyst are forbidden", async () => {
    const { ctx, store } = await setup("roles");
    const page = (await getStorefrontAdminView(db, ctx, store.id)).pages[0]!;
    for (const role of ["owner", "admin", "manager"] as const) {
      await expect(getStorefrontAdminView(db, asRole(ctx, role), store.id)).resolves.toBeTruthy();
    }
    for (const role of ["staff", "analyst"] as const) {
      const c = asRole(ctx, role);
      await expect(getStorefrontAdminView(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
      await expect(updateStorefrontTheme(db, c, store.id, { preset: "classic", tagline: "", announcement: "", sections: [] })).rejects.toMatchObject({ code: "forbidden" });
      await expect(updateStorePage(db, c, store.id, page.id, { title: "Nope", body: "", published: false })).rejects.toMatchObject({ code: "forbidden" });
      await expect(reapplyStorefrontDefaults(db, c, store.id)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("connected stores have no storefront admin", async () => {
    const ctx = await makeTenant(db, "adminc");
    const { store } = await connectCustomStore(db, ctx, { name: "Their Site", websiteUrl: "https://shop.example.test" });
    await expect(getStorefrontAdminView(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
  });
});
