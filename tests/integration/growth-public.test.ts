import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";

// getDb() and the storefront loaders are marked server-only; the marker throws outside the Next bundle.
vi.mock("server-only", () => ({}));
let db: Db;
vi.mock("@/server/db/client", () => ({ getDb: async () => db }));

import { storeDomains, stores, type Store } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { createCategory, createProduct, createVariant } from "@/server/modules/catalogue";
import { upsertSeoMeta, createRedirect } from "@/server/modules/seo";
import { addCustomDomain, setPrimary, txtRecordName, txtRecordValue, verifyDomain } from "@/server/modules/domains";
import { storefrontMetadata, type StorefrontTarget } from "@/components/storefront/render";
import { robotsResponse, sitemapResponse } from "@/components/storefront/feeds";
import { productJsonLd, jsonLdString } from "@/components/storefront/views";
import { loadPublicRedirect, loadStorefrontView } from "@/components/storefront/load";
import { freshDb, makeTenant } from "../helpers";

const saved = { ...process.env };
beforeAll(async () => {
  db = await freshDb();
  process.env.STORE_ROOT_DOMAIN = "shops.example.net";
  process.env.APP_URL = "https://app.example.net";
});
afterAll(() => {
  process.env = saved;
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label: string, status: "active" | "draft" | "paused" = "active") {
  const ctx = await makeTenant(db, label);
  const created = await createNativeStore(db, ctx, profile);
  await db.update(stores).set({ status }).where(eq(stores.id, created.id));
  const [store] = await db.select().from(stores).where(eq(stores.id, created.id));
  return { ctx, store: store! };
}
const target = (store: Store, preview = false): StorefrontTarget => ({ store, basePath: `/s/${store.slug}`, preview });
const req = (path = "/") => new Request(`https://app.example.net${path}`);

async function product(ctx: Awaited<ReturnType<typeof setup>>["ctx"], store: Store, name: string, opts: { stock?: number } = {}) {
  const p = await createProduct(db, ctx, store.id, { name, description: "Soft merino wool.\n\nHand finished.", basePriceMinor: 129900, status: "active" });
  await createVariant(db, ctx, store.id, p.id, { sku: `${name.replace(/\W/g, "")}-1`, title: "Default", initialStock: opts.stock ?? 5, trackStock: true });
  return p;
}

describe("storefront metadata from seo_meta", () => {
  it("uses merchant fields (title, description, robots, Open Graph, Twitter, canonical) with safe fallbacks otherwise", async () => {
    const { ctx, store } = await setup("md");
    const p = await product(ctx, store, "Wool Scarf");
    const t = target(store);

    // Fallbacks first.
    let m = await storefrontMetadata(t, ["products", p.slug], {});
    expect(m.title).toEqual({ absolute: "Wool Scarf · Aurora Goods" });
    expect(m.description).toContain("Soft merino wool");
    expect(m.robots).toBeUndefined();
    expect((m.openGraph as { title?: string }).title).toBe("Wool Scarf · Aurora Goods");
    expect((m.twitter as { card?: string }).card).toBe("summary");
    expect((m.alternates as { canonical?: string }).canonical).toBe(`https://${store.slug}.shops.example.net/products/${p.slug}`);

    await upsertSeoMeta(db, ctx, store.id, {
      entityType: "product", entityId: p.id,
      metaTitle: "Buy the Wool Scarf", metaDescription: "Merino, hand finished.", robots: "index",
      ogTitle: "Share title", ogDescription: "Share description", ogImageUrl: "https://img.example.org/scarf.jpg",
    });
    m = await storefrontMetadata(t, ["products", p.slug], {});
    expect(m.title).toEqual({ absolute: "Buy the Wool Scarf" });
    expect(m.description).toBe("Merino, hand finished.");
    expect(m.openGraph).toMatchObject({ title: "Share title", description: "Share description", images: [{ url: "https://img.example.org/scarf.jpg" }], siteName: "Aurora Goods" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "Share title", images: ["https://img.example.org/scarf.jpg"] });

    // noindex from the merchant
    await upsertSeoMeta(db, ctx, store.id, { entityType: "product", entityId: p.id, metaTitle: "", metaDescription: "", robots: "noindex", ogTitle: "", ogDescription: "" });
    m = await storefrontMetadata(t, ["products", p.slug], {});
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(m.title).toEqual({ absolute: "Wool Scarf · Aurora Goods" });
  });

  it("home, category and page overrides apply to their own entity only", async () => {
    const { ctx, store } = await setup("md2");
    const cat = await createCategory(db, ctx, store.id, { name: "Winter" });
    const p = await createProduct(db, ctx, store.id, { name: "Cap", basePriceMinor: 500, status: "active", categoryId: cat.id });
    await createVariant(db, ctx, store.id, p.id, { sku: "CAP-1", title: "D", initialStock: 3, trackStock: true });
    await upsertSeoMeta(db, ctx, store.id, { entityType: "home", metaTitle: "Aurora: handmade", metaDescription: "Home desc", robots: "index", ogTitle: "", ogDescription: "" });
    await upsertSeoMeta(db, ctx, store.id, { entityType: "category", entityId: cat.id, metaTitle: "Winter picks", metaDescription: "", robots: "index", ogTitle: "", ogDescription: "" });
    const t = target(store);
    expect((await storefrontMetadata(t, [], {})).title).toEqual({ absolute: "Aurora: handmade" });
    expect((await storefrontMetadata(t, ["shop"], { category: cat.slug })).title).toEqual({ absolute: "Winter picks" });
    expect((await storefrontMetadata(t, ["shop"], {})).title).toEqual({ absolute: "Shop · Aurora Goods" });
    expect((await storefrontMetadata(t, ["products", p.slug], {})).title).toEqual({ absolute: "Cap · Aurora Goods" });
  });

  it("canonical uses the verified primary custom domain once set", async () => {
    const { ctx, store } = await setup("md3");
    const d = await addCustomDomain(db, ctx, store.id, "shop.md3-example.org");
    await verifyDomain(db, ctx, d.id, { resolveTxt: async () => [[txtRecordValue(d.verificationToken)]] });
    expect(txtRecordName(d.hostname)).toContain("_digitechzo-verify");
    await setPrimary(db, ctx, store.id, d.id);
    // Until the certificate is confirmed the platform address stays canonical.
    expect((((await storefrontMetadata(target(store), [], {})).alternates as { canonical?: string }).canonical)).toBe(`https://${store.slug}.shops.example.net`);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, d.id));
    const m = await storefrontMetadata(target(store), [], {});
    expect((m.alternates as { canonical?: string }).canonical).toBe("https://shop.md3-example.org");
  });

  it("noindex for draft and unpublished stores, previews, cart, checkout and order pages, and reveals nothing", async () => {
    for (const status of ["draft", "paused"] as const) {
      const { ctx, store } = await setup(`md4${status}`, status);
      await upsertSeoMeta(db, ctx, store.id, { entityType: "home", metaTitle: "Secret launch", metaDescription: "Secret", robots: "index", ogTitle: "", ogDescription: "" });
      const m = await storefrontMetadata(target(store), [], {});
      expect(m.robots).toEqual({ index: false, follow: false });
      expect(JSON.stringify(m)).not.toContain("Secret");
      expect(JSON.stringify(m)).not.toContain("Aurora");
      expect(m.openGraph).toBeUndefined();
    }
    const { store } = await setup("md5");
    for (const seg of [["cart"], ["checkout"], ["order"]]) {
      const m = await storefrontMetadata(target(store), seg, {});
      expect(m.robots).toEqual({ index: false, follow: false });
      expect(m.alternates).toBeUndefined();
    }
    const pv = await storefrontMetadata(target(store, true), [], {});
    expect(pv.robots).toEqual({ index: false, follow: false });
    // Unknown page: noindex too.
    expect((await storefrontMetadata(target(store), ["nope", "x"], {})).robots).toEqual({ index: false, follow: false });
  });

  it("is tenant-safe: another store's SEO row never shows on this store", async () => {
    const a = await setup("md6a");
    const b = await setup("md6b");
    await upsertSeoMeta(db, a.ctx, a.store.id, { entityType: "home", metaTitle: "A only", metaDescription: "", robots: "index", ogTitle: "", ogDescription: "" });
    expect((await storefrontMetadata(target(b.store), [], {})).title).toEqual({ absolute: "Aurora Goods" });
  });
});

describe("JSON-LD Product structured data uses only real data", () => {
  it("name, description, price, currency, availability from stock; no ratings or reviews", async () => {
    const { ctx, store } = await setup("ld");
    const inStock = await product(ctx, store, "Scarf", { stock: 9 });
    const sold = await product(ctx, store, "Gone", { stock: 0 });
    for (const [p, availability] of [[inStock, "https://schema.org/InStock"], [sold, "https://schema.org/OutOfStock"]] as const) {
      const loaded = (await loadStorefrontView(store, ["products", p.slug], {}))!;
      expect(loaded.view.kind).toBe("product");
      const ld = productJsonLd({ url: `https://x.example/products/${p.slug}`, view: loaded.view as never, description: "Soft merino wool." });
      expect(ld).toMatchObject({ "@type": "Product", name: p.name, description: "Soft merino wool.", offers: { "@type": "Offer", priceCurrency: "INR", price: "1299.00", availability } });
      const json = jsonLdString(ld);
      expect(json).not.toMatch(/aggregateRating|review|ratingValue|reviewCount/i);
    }
  });
  it("escapes < so a product name can never close the script tag", () => {
    const json = jsonLdString({ name: "</script><script>alert(1)</script>" });
    expect(json).not.toContain("</script>");
  });
});

describe("sitemap.xml and robots.txt responses", () => {
  it("published store: XML lists only indexable published content; robots disallows cart/checkout/order and links the sitemap", async () => {
    const { ctx, store } = await setup("fd");
    const p = await product(ctx, store, "Listed");
    const res = await sitemapResponse(store, req(), `/s/${store.slug}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    const xml = await res.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain(`https://${store.slug}.shops.example.net/products/${p.slug}</loc>`);
    expect(xml).toMatch(/<lastmod>\d{4}-\d\d-\d\dT/);
    expect(xml).not.toMatch(/\/cart|\/checkout|\/order/);

    const robots = await robotsResponse(store, req(), "");
    const txt = await robots.text();
    expect(txt).toMatch(/Disallow: \/cart\n/);
    expect(txt).toMatch(/Disallow: \/checkout\n/);
    expect(txt).toMatch(/Disallow: \/order\n/);
    expect(txt).toContain(`Sitemap: https://${store.slug}.shops.example.net/sitemap.xml`);
  });
  it("draft or unpublished store: no sitemap (404, noindex), robots disallows all and names nothing", async () => {
    for (const status of ["draft", "paused"] as const) {
      const { ctx, store } = await setup(`fd${status}`, status);
      await product(ctx, store, "Hidden");
      const s = await sitemapResponse(store, req(), "");
      expect(s.status).toBe(404);
      expect(s.headers.get("x-robots-tag")).toBe("noindex");
      const r = await robotsResponse(store, req(), "");
      const txt = await r.text();
      expect(txt).toBe("User-agent: *\nDisallow: /\n");
    }
    expect((await sitemapResponse(null, req(), "")).status).toBe(404);
    expect((await robotsResponse(null, req(), "")).status).toBe(404);
  });
  it("uses the verified primary custom domain as the origin", async () => {
    const { ctx, store } = await setup("fd2");
    const d = await addCustomDomain(db, ctx, store.id, "shop.fd2-example.org");
    await verifyDomain(db, ctx, d.id, { resolveTxt: async () => [[txtRecordValue(d.verificationToken)]] });
    await setPrimary(db, ctx, store.id, d.id);
    await db.update(storeDomains).set({ sslStatus: "active" }).where(eq(storeDomains.id, d.id));
    const xml = await (await sitemapResponse(store, req(), "")).text();
    expect(xml).toContain("<loc>https://shop.fd2-example.org/</loc>");
    expect(await (await robotsResponse(store, req(), "")).text()).toContain("Sitemap: https://shop.fd2-example.org/sitemap.xml");
  });
});

describe("redirects at the public edge", () => {
  it("apply to unknown paths only, scoped to the store", async () => {
    const a = await setup("rd");
    const b = await setup("rd2");
    await createRedirect(db, a.ctx, a.store.id, { fromPath: "/old-shop", toPath: "/shop", status: 301 });
    await createRedirect(db, a.ctx, a.store.id, { fromPath: "/pages/about", toPath: "/shop", status: 302 });
    // Unknown path: the view loader returns null and a redirect exists.
    expect(await loadStorefrontView(a.store, ["old-shop"], {})).toBeNull();
    expect(await loadPublicRedirect(a.store, "/old-shop")).toEqual({ toPath: "/shop", status: 301 });
    expect(await loadPublicRedirect(b.store, "/old-shop")).toBeNull();
    // Never for a shipped route like cart.
    await expect(createRedirect(db, a.ctx, a.store.id, { fromPath: "/cart", toPath: "/shop" })).rejects.toMatchObject({ code: "validation" });
  });
});
