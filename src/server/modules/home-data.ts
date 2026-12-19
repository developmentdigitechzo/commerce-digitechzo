/**
 * Public, read-only data the homepage sections render from. NO authentication: callers pass a store that
 * was already resolved (public slug/host, or the authenticated preview). Everything is bounded and scoped by
 * tenant AND store, and goes through the public visibility rules in storefront.ts (active, sellable, priced).
 * Nothing here is invented: an empty list means the section is hidden.
 */
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { orderItems, orders, products, variants, type Store } from "@/server/db/schema";
import { firstParagraph } from "@/lib/page-body";
import type { DataSummary, DesignPack, HomeConfig } from "@/lib/design/types";
import {
  getPublicPage,
  listPublicCategories,
  listPublicPages,
  listPublicProducts,
  type PublicCategory,
  type PublicProductCard,
} from "./storefront";
import { getPublicPaymentMethods } from "./storefront-checkout";

export interface TrustFact {
  id: string;
  label: string;
  /** Internal store path, e.g. "/pages/returns". */
  href?: string;
}

export interface CardExtras {
  colours: string[];
  sizes: string[];
  isNew: boolean;
}

export interface HomeData {
  categories: PublicCategory[];
  latest: PublicProductCard[];
  newArrivals: PublicProductCard[];
  bestSellers: PublicProductCard[];
  aboutTeaser: string;
  trustFacts: TrustFact[];
  /** Products the merchant chose, by slug (only those still publicly visible). */
  chosen: Record<string, PublicProductCard>;
  /** Products of each chosen category, by category slug. */
  byCategory: Record<string, PublicProductCard[]>;
  /** Colour/size/new info for every card above, by product slug. */
  extras: Record<string, CardExtras>;
}

const LATEST = 24;
const CATEGORY_ROW = 12;
const COLOUR_KEY = /^colou?rs?$/i;
const SIZE_KEY = /^sizes?$/i;

export function summarize(d: HomeData): DataSummary {
  return {
    productCount: d.latest.length,
    categoryCount: d.categories.length,
    newArrivalCount: d.newArrivals.length,
    bestSellerCount: d.bestSellers.length,
    hasAbout: d.aboutTeaser.length > 0,
    trustFactCount: d.trustFacts.length,
    richCategorySlugs: d.categories
      .filter((c) => c.productCount >= 3)
      .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name))
      .map((c) => c.slug),
  };
}

async function bestSellerSlugs(db: Db, store: Pick<Store, "id" | "tenantId">): Promise<string[]> {
  const rows = await db
    .select({ slug: products.slug, qty: sql<number>`sum(${orderItems.quantity})`.mapWith(Number) })
    .from(orderItems)
    .innerJoin(orders, and(eq(orders.id, orderItems.orderId), eq(orders.tenantId, orderItems.tenantId), eq(orders.storeId, orderItems.storeId)))
    .innerJoin(products, and(eq(products.id, orderItems.productId), eq(products.tenantId, orderItems.tenantId), eq(products.storeId, orderItems.storeId)))
    .where(and(eq(orderItems.tenantId, store.tenantId), eq(orderItems.storeId, store.id), ne(orders.status, "cancelled"), eq(products.status, "active")))
    .groupBy(products.slug)
    .orderBy(sql`sum(${orderItems.quantity}) desc`, products.slug)
    .limit(12);
  return rows.map((r) => r.slug);
}

async function trustFacts(db: Db, store: Pick<Store, "id" | "tenantId">): Promise<TrustFact[]> {
  const [methods, pages] = await Promise.all([getPublicPaymentMethods(db, store), listPublicPages(db, store)]);
  const facts: TrustFact[] = [];
  if (methods.cod) facts.push({ id: "cod", label: "Cash on delivery available" });
  if (methods.online) facts.push({ id: "online", label: "Pay online at checkout" });
  const returns = pages.find((p) => p.slug === "returns");
  if (returns) facts.push({ id: "returns", label: "Read our returns policy", href: "/pages/returns" });
  const shipping = pages.find((p) => p.slug === "shipping");
  if (shipping) facts.push({ id: "shipping", label: "Read our shipping information", href: "/pages/shipping" });
  return facts;
}

async function extrasFor(db: Db, store: Pick<Store, "id" | "tenantId">, slugs: string[], newWindowDays: number): Promise<Record<string, CardExtras>> {
  if (slugs.length === 0) return {};
  const unique = [...new Set(slugs)].slice(0, 120);
  const [created, opts] = await Promise.all([
    db
      .select({ slug: products.slug, createdAt: products.createdAt })
      .from(products)
      .where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), inArray(products.slug, unique))),
    db
      .select({ slug: products.slug, options: variants.optionValues })
      .from(variants)
      .innerJoin(products, and(eq(products.id, variants.productId), eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId)))
      .where(and(eq(variants.tenantId, store.tenantId), eq(variants.storeId, store.id), isNull(variants.archivedAt), inArray(products.slug, unique)))
      .limit(2000),
  ]);
  const out: Record<string, CardExtras> = {};
  const cutoff = Date.now() - newWindowDays * 86_400_000;
  for (const c of created) out[c.slug] = { colours: [], sizes: [], isNew: c.createdAt.getTime() >= cutoff };
  for (const o of opts) {
    const e = out[o.slug];
    if (!e) continue;
    for (const [k, v] of Object.entries(o.options ?? {})) {
      const val = String(v).trim();
      if (!val) continue;
      if (COLOUR_KEY.test(k) && !e.colours.includes(val)) e.colours.push(val);
      else if (SIZE_KEY.test(k) && !e.sizes.includes(val)) e.sizes.push(val);
    }
  }
  return out;
}

/**
 * Loads what the homepage needs. `config` (when given) says which hand-picked products and categories to fetch;
 * without it only the data needed for composition is loaded.
 */
export async function loadHomeData(db: Db, store: Store, pack: DesignPack, config: HomeConfig | null): Promise<HomeData> {
  const chosenSlugs = new Set<string>();
  const categorySlugs = new Set<string>();
  for (const s of config?.sections ?? []) {
    for (const p of s.content.productSlugs ?? []) chosenSlugs.add(p);
    for (const c of s.content.categorySlugs ?? []) if (s.key === "collection_grid") categorySlugs.add(c);
  }
  const [categories, latestPage, about, facts, bestSlugs] = await Promise.all([
    listPublicCategories(db, store),
    listPublicProducts(db, store, { pageSize: LATEST, sort: "newest" }),
    getPublicPage(db, store, "about"),
    trustFacts(db, store),
    bestSellerSlugs(db, store),
  ]);
  const latest = latestPage.items;

  const wanted = [...chosenSlugs, ...bestSlugs];
  const [chosenPage, perCategory] = await Promise.all([
    wanted.length > 0 ? listPublicProducts(db, store, { slugs: wanted, pageSize: 48 }) : Promise.resolve({ items: [] as PublicProductCard[] }),
    Promise.all([...categorySlugs].slice(0, 8).map(async (c) => [c, (await listPublicProducts(db, store, { category: c, pageSize: CATEGORY_ROW, sort: "newest" })).items] as const)),
  ]);
  const bySlug = new Map<string, PublicProductCard>();
  for (const c of [...latest, ...chosenPage.items]) bySlug.set(c.slug, c);
  const chosen: Record<string, PublicProductCard> = {};
  for (const slug of chosenSlugs) {
    const c = bySlug.get(slug);
    if (c) chosen[slug] = c;
  }
  const bestSellers = bestSlugs.map((s) => bySlug.get(s)).filter((c): c is PublicProductCard => Boolean(c)).slice(0, 8);
  const byCategory: Record<string, PublicProductCard[]> = Object.fromEntries(perCategory);

  const allSlugs = [...bySlug.keys(), ...perCategory.flatMap(([, items]) => items.map((i) => i.slug))];
  const extras = await extrasFor(db, store, allSlugs, pack.productCard.newWindowDays);
  const newArrivals = latest.filter((c) => extras[c.slug]?.isNew).slice(0, 8);

  return {
    categories,
    latest,
    newArrivals,
    bestSellers,
    aboutTeaser: about ? firstParagraph(about.body) : "",
    trustFacts: facts,
    chosen,
    byCategory,
    extras,
  };
}
