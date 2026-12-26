/**
 * Public storefront reads. NO authentication: callers derive the store from the public slug only
 * (getPublicStoreBySlug) and pass that store here. Everything is scoped by tenant AND store.
 *
 * Visibility rule: a product is public only if it is `active` and has at least one non-archived variant
 * whose effective price (variant override, else product base) is above zero. Draft/archived products,
 * archived variants and other stores' rows are never returned.
 *
 * DTOs deliberately carry no tenant/store ids, no timestamps, no SKUs and no stock counts beyond a label
 * ("In stock" / "Only N left" when N <= 5 / "Sold out").
 */
import { publicImagesByProduct, type PublicImage } from "./media";
import { getPublicProductExtras, type PublicProductExtras } from "./product-studio";
import { and, asc, desc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { categories, inventoryLevels, products, storePages, storeThemes, variants, type Store } from "@/server/db/schema";
import { DEFAULT_SECTIONS, isThemePreset, SECTION_KEYS, type SectionConfig, type ThemePresetKey } from "@/lib/storefront-themes";

export const MAX_PAGE_SIZE = 48;
export const LOW_STOCK_THRESHOLD = 5;
const MAX_PAGE = 500;
const MAX_QUERY_LENGTH = 80;

export type PublicStoreRef = Pick<Store, "id" | "tenantId">;
export type Availability = "in_stock" | "low_stock" | "sold_out";

export interface PublicCategory {
  slug: string;
  name: string;
  productCount: number;
}

export interface PublicProductCard {
  slug: string;
  name: string;
  category: { slug: string; name: string } | null;
  currency: string;
  /** Lowest sellable price, integer minor units. */
  priceMinor: number;
  /** True when variants have different prices ("From ..."). */
  hasPriceRange: boolean;
  availability: Availability;
  stockLabel: string;
  /** Main product photo, when the merchant added one. Null means the typographic placeholder is shown. */
  image?: PublicImage | null;
}

export interface PublicVariant {
  /** Opaque id; the cart will need it later. */
  id: string;
  title: string;
  options: Record<string, string>;
  priceMinor: number;
  availability: Availability;
  stockLabel: string;
  /** Units that can be bought when stock is limiting and low; undefined when not limiting or plentiful. */
  left?: number;
}

export interface PublicProduct {
  slug: string;
  name: string;
  description: string;
  category: { slug: string; name: string } | null;
  currency: string;
  variants: PublicVariant[];
  priceMinor: number;
  maxPriceMinor: number;
  availability: Availability;
  stockLabel: string;
  /** Product photos, main one first. Empty means the typographic placeholder is shown. */
  images?: PublicImage[];
  /** Merchant-confirmed attributes, features and size guide (never AI-invented facts). */
  extras?: PublicProductExtras | null;
}

export interface PublicProductPage {
  items: PublicProductCard[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type ProductSort = "newest" | "price_asc" | "price_desc" | "name";
export const PRODUCT_SORTS: readonly ProductSort[] = ["newest", "price_asc", "price_desc", "name"];

export function stockLabel(a: Availability, left?: number): string {
  if (a === "sold_out") return "Sold out";
  if (a === "low_stock") return `Only ${left} left`;
  return "In stock";
}

/** Escapes LIKE metacharacters so user search text is matched literally. */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Effective per-variant price expression. */
const effPrice = sql`coalesce(${variants.priceOverrideMinor}, ${products.basePriceMinor})`;
/** A variant can be bought: untracked, backorders allowed, or stock on hand. */
const unbounded = sql`(not ${variants.trackStock} or coalesce(${inventoryLevels.allowNegative}, false))`;
const onHand = sql`greatest(coalesce(${inventoryLevels.onHand}, 0), 0)`;

function availabilityOf(anyAvailable: boolean, unboundedAny: boolean, trackedOnHand: number): { a: Availability; left?: number } {
  if (!anyAvailable) return { a: "sold_out" };
  if (!unboundedAny && trackedOnHand <= LOW_STOCK_THRESHOLD) return { a: "low_stock", left: trackedOnHand };
  return { a: "in_stock" };
}

/** Joins that define a "sellable variant" for a product: non-archived, priced above zero, same tenant+store. */
export function sellableVariantJoin() {
  return and(
    eq(variants.tenantId, products.tenantId),
    eq(variants.storeId, products.storeId),
    eq(variants.productId, products.id),
    isNull(variants.archivedAt),
    sql`${effPrice} > 0`,
  );
}

function clampPage(page: unknown): number {
  const n = typeof page === "number" ? page : Number.parseInt(String(page ?? "1"), 10);
  return Number.isFinite(n) ? Math.min(MAX_PAGE, Math.max(1, Math.trunc(n))) : 1;
}
function clampSize(size: unknown, fallback = 24): number {
  const n = typeof size === "number" ? size : Number.parseInt(String(size ?? ""), 10);
  return Number.isFinite(n) ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(n))) : fallback;
}

/** Public input must never reach the database with control characters (a NUL makes Postgres throw). */
function clean(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
}

export interface ListPublicProductsOptions {
  category?: string;
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: ProductSort;
  /** Price range in minor units, applied to the product's lowest sellable price ("From" price). */
  minPriceMinor?: number;
  maxPriceMinor?: number;
  /** Only these product slugs (bounded to 48). Used for wishlist and recently-viewed cards. */
  slugs?: string[];
}

const MAX_PRICE_FILTER = 2_147_483_647;
function clampPrice(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.trunc(v), MAX_PRICE_FILTER) : null;
}
/** Lowest sellable price of the product row in scope (same rule as the card's "From" price). */
const lowestPrice = sql`(select min(coalesce(v2.price_override_minor, ${products.basePriceMinor})) from variants v2 where v2.tenant_id = ${products.tenantId} and v2.store_id = ${products.storeId} and v2.product_id = ${products.id} and v2.archived_at is null and coalesce(v2.price_override_minor, ${products.basePriceMinor}) > 0)`;

export async function listPublicProducts(db: Db, store: PublicStoreRef, opts: ListPublicProductsOptions = {}): Promise<PublicProductPage> {
  const page = clampPage(opts.page);
  const pageSize = clampSize(opts.pageSize);
  const q = clean(opts.q ?? "").slice(0, MAX_QUERY_LENGTH);
  const categorySlug = clean(opts.category ?? "").toLowerCase().slice(0, 80);
  const sort: ProductSort = PRODUCT_SORTS.includes(opts.sort as ProductSort) ? (opts.sort as ProductSort) : "newest";
  const minP = clampPrice(opts.minPriceMinor);
  const maxP = clampPrice(opts.maxPriceMinor);
  const slugs = opts.slugs ? [...new Set(opts.slugs.map((x) => clean(String(x)).toLowerCase().slice(0, 80)).filter(Boolean))].slice(0, MAX_PAGE_SIZE) : null;
  if (slugs && slugs.length === 0) return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };

  const filters = and(
    eq(products.tenantId, store.tenantId),
    eq(products.storeId, store.id),
    eq(products.status, "active"),
    q ? ilike(products.name, `%${escapeLike(q)}%`) : undefined,
    categorySlug ? eq(categories.slug, categorySlug) : undefined,
    minP !== null ? sql`${lowestPrice} >= ${minP}` : undefined,
    maxP !== null ? sql`${lowestPrice} <= ${maxP}` : undefined,
    slugs ? inArray(products.slug, slugs) : undefined,
  );
  const categoryJoin = and(
    eq(categories.tenantId, products.tenantId),
    eq(categories.storeId, products.storeId),
    eq(categories.id, products.categoryId),
    isNull(categories.archivedAt),
  );

  const minPrice = sql<number>`min(${effPrice})`;
  const orderBy =
    sort === "price_asc"
      ? [asc(minPrice), asc(products.id)]
      : sort === "price_desc"
        ? [desc(minPrice), asc(products.id)]
        : sort === "name"
          ? [asc(sql`lower(${products.name})`), asc(products.id)]
          : [desc(products.createdAt), asc(products.id)];

  const countQuery = db
    .select({ n: sql<number>`count(distinct ${products.id})`.mapWith(Number) })
    .from(products)
    .innerJoin(variants, sellableVariantJoin())
    // Archived categories never match (the join condition excludes them), so filtering by one returns nothing.
    .leftJoin(categories, categoryJoin)
    .where(filters);

  const [countRow] = await countQuery;
  const total = countRow?.n ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rows =
    total === 0 || (page - 1) * pageSize >= total
      ? []
      : await db
          .select({
            id: products.id,
            slug: products.slug,
            name: products.name,
            currency: products.currency,
            catSlug: categories.slug,
            catName: categories.name,
            minPrice: minPrice.mapWith(Number),
            maxPrice: sql<number>`max(${effPrice})`.mapWith(Number),
            anyAvailable: sql<boolean>`bool_or(${unbounded} or ${onHand} > 0)`,
            anyUnbounded: sql<boolean>`bool_or(${unbounded})`,
            trackedOnHand: sql<number>`coalesce(sum(case when ${unbounded} then 0 else ${onHand} end), 0)`.mapWith(Number),
          })
          .from(products)
          .innerJoin(variants, sellableVariantJoin())
          .leftJoin(inventoryLevels, and(eq(inventoryLevels.variantId, variants.id), eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId)))
          .leftJoin(categories, categoryJoin)
          .where(filters)
          .groupBy(products.id, categories.id)
          .orderBy(...orderBy)
          .limit(pageSize)
          .offset((page - 1) * pageSize);

  const mainImages = await publicImagesByProduct(db, store, rows.map((r) => r.id), { primaryOnly: true });
  const items: PublicProductCard[] = rows.map((r) => {
    const av = availabilityOf(r.anyAvailable, r.anyUnbounded, r.trackedOnHand);
    return {
      slug: r.slug,
      name: r.name,
      category: r.catSlug && r.catName ? { slug: r.catSlug, name: r.catName } : null,
      currency: r.currency,
      priceMinor: r.minPrice,
      hasPriceRange: r.maxPrice !== r.minPrice,
      availability: av.a,
      stockLabel: stockLabel(av.a, av.left),
      image: mainImages.get(r.id)?.[0] ?? null,
    };
  });
  return { items, total, page, pageSize, totalPages };
}

export async function getPublicProduct(db: Db, store: PublicStoreRef, productSlug: string): Promise<PublicProduct | null> {
  const slug = clean(productSlug).toLowerCase().slice(0, 80);
  if (!slug) return null;
  const [p] = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      currency: products.currency,
      basePrice: products.basePriceMinor,
      catSlug: categories.slug,
      catName: categories.name,
    })
    .from(products)
    .leftJoin(
      categories,
      and(eq(categories.tenantId, products.tenantId), eq(categories.storeId, products.storeId), eq(categories.id, products.categoryId), isNull(categories.archivedAt)),
    )
    .where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), eq(products.status, "active"), eq(products.slug, slug)))
    .limit(1);
  if (!p) return null;

  const vrows = await db
    .select({
      id: variants.id,
      title: variants.title,
      options: variants.optionValues,
      price: sql<number>`coalesce(${variants.priceOverrideMinor}, ${p.basePrice})`.mapWith(Number),
      trackStock: variants.trackStock,
      allowNegative: inventoryLevels.allowNegative,
      onHand: inventoryLevels.onHand,
    })
    .from(variants)
    .leftJoin(inventoryLevels, and(eq(inventoryLevels.variantId, variants.id), eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId)))
    .where(
      and(
        eq(variants.tenantId, store.tenantId),
        eq(variants.storeId, store.id),
        eq(variants.productId, p.id),
        isNull(variants.archivedAt),
        sql`coalesce(${variants.priceOverrideMinor}, ${p.basePrice}) > 0`,
      ),
    )
    .orderBy(asc(variants.createdAt), asc(variants.id))
    .limit(100);
  if (vrows.length === 0) return null;

  let anyAvailable = false;
  let anyUnbounded = false;
  let tracked = 0;
  const outVariants: PublicVariant[] = vrows.map((v) => {
    const isUnbounded = !v.trackStock || Boolean(v.allowNegative);
    const have = Math.max(v.onHand ?? 0, 0);
    const av = availabilityOf(isUnbounded || have > 0, isUnbounded, have);
    anyAvailable ||= isUnbounded || have > 0;
    anyUnbounded ||= isUnbounded;
    if (!isUnbounded) tracked += have;
    return { id: v.id, title: v.title, options: v.options ?? {}, priceMinor: v.price, availability: av.a, stockLabel: stockLabel(av.a, av.left), ...(av.left !== undefined ? { left: av.left } : {}) };
  });
  const prices = outVariants.map((v) => v.priceMinor);
  const overall = availabilityOf(anyAvailable, anyUnbounded, tracked);
  const [imageMap, extras] = await Promise.all([publicImagesByProduct(db, store, [p.id]), getPublicProductExtras(db, store, p.id)]);
  return {
    images: imageMap.get(p.id) ?? [],
    extras,
    slug: p.slug,
    name: p.name,
    description: p.description,
    category: p.catSlug && p.catName ? { slug: p.catSlug, name: p.catName } : null,
    currency: p.currency,
    variants: outVariants,
    priceMinor: Math.min(...prices),
    maxPriceMinor: Math.max(...prices),
    availability: overall.a,
    stockLabel: stockLabel(overall.a, overall.left),
  };
}

/** Non-archived categories that contain at least one public product (empty categories are never advertised). */
export async function listPublicCategories(db: Db, store: PublicStoreRef): Promise<PublicCategory[]> {
  const rows = await db
    .select({ slug: categories.slug, name: categories.name, n: sql<number>`count(distinct ${products.id})`.mapWith(Number) })
    .from(categories)
    .innerJoin(
      products,
      and(
        eq(products.tenantId, categories.tenantId),
        eq(products.storeId, categories.storeId),
        eq(products.categoryId, categories.id),
        eq(products.status, "active"),
      ),
    )
    .innerJoin(variants, sellableVariantJoin())
    .where(and(eq(categories.tenantId, store.tenantId), eq(categories.storeId, store.id), isNull(categories.archivedAt)))
    .groupBy(categories.id)
    .orderBy(asc(sql`lower(${categories.name})`))
    .limit(60);
  return rows.map((r) => ({ slug: r.slug, name: r.name, productCount: r.n }));
}

/* ----------------------------------------------------- theme and pages */

export interface PublicThemeConfig {
  preset: ThemePresetKey;
  tagline: string;
  announcement: string;
  sections: SectionConfig[];
}

export function defaultThemeConfig(): PublicThemeConfig {
  return { preset: "classic", tagline: "", announcement: "", sections: DEFAULT_SECTIONS.map((s) => ({ ...s })) };
}

/** Defensive normalisation of the stored jsonb (unknown keys dropped, missing keys appended as hidden-safe defaults). */
export function normalizeSections(raw: unknown): SectionConfig[] {
  const seen = new Set<string>();
  const out: SectionConfig[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const key = (item as { key?: unknown })?.key;
      if (typeof key === "string" && (SECTION_KEYS as readonly string[]).includes(key) && !seen.has(key)) {
        seen.add(key);
        out.push({ key: key as SectionConfig["key"], visible: (item as { visible?: unknown }).visible !== false });
      }
    }
  }
  for (const d of DEFAULT_SECTIONS) if (!seen.has(d.key)) out.push({ ...d });
  return out;
}

export async function getPublicTheme(db: Db, store: PublicStoreRef): Promise<PublicThemeConfig> {
  const [t] = await db
    .select()
    .from(storeThemes)
    .where(and(eq(storeThemes.tenantId, store.tenantId), eq(storeThemes.storeId, store.id)))
    .limit(1);
  if (!t) return defaultThemeConfig();
  return {
    preset: isThemePreset(t.preset) ? t.preset : "classic",
    tagline: t.tagline,
    announcement: t.announcement,
    sections: normalizeSections(t.sections),
  };
}

export interface PublicPageLink {
  slug: string;
  title: string;
}
export interface PublicPage extends PublicPageLink {
  body: string;
}

export async function listPublicPages(db: Db, store: PublicStoreRef): Promise<PublicPageLink[]> {
  return db
    .select({ slug: storePages.slug, title: storePages.title })
    .from(storePages)
    .where(and(eq(storePages.tenantId, store.tenantId), eq(storePages.storeId, store.id), eq(storePages.published, true)))
    .orderBy(asc(storePages.sort), asc(storePages.title))
    .limit(30);
}

export async function getPublicPage(db: Db, store: PublicStoreRef, pageSlug: string): Promise<PublicPage | null> {
  const slug = clean(pageSlug).toLowerCase().slice(0, 80);
  if (!slug) return null;
  const [p] = await db
    .select({ slug: storePages.slug, title: storePages.title, body: storePages.body })
    .from(storePages)
    .where(and(eq(storePages.tenantId, store.tenantId), eq(storePages.storeId, store.id), eq(storePages.published, true), eq(storePages.slug, slug)))
    .limit(1);
  return p ?? null;
}
