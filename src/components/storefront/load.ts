import "server-only";
import { cache } from "react";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { getPublicStoreBySlug } from "@/server/modules/stores";
import { canonicalOriginForStore, resolvePublicHost } from "@/server/modules/domains";
import { findPublicRedirect, getPublicSeo, type PublicSeo, type PublicSeoRef } from "@/server/modules/seo";
import { getPublicPaymentMethods } from "@/server/modules/storefront-checkout";
import { getPublicPost, hasPublicPosts, listPublicPosts, previewGetPost, previewListPosts, type PublicPostCard, type PublicPostFull } from "@/server/modules/blog";
import { getPreviewHome, getPublishedHome } from "@/server/modules/home-design";
import { TRY_ON_RESULT_LABEL, isTryOnLive } from "@/server/modules/ai-features";
import { loadHomeData, type HomeData } from "@/server/modules/home-data";
import { loadQuickBuy } from "./quick";
import type { QuickBuy } from "./parts";
import type { DesignPack, HomeConfig } from "@/lib/design/types";
import { isLookupSlug } from "@/lib/storefront-routing";
import { firstParagraph } from "@/lib/page-body";
import { parseMajorToMinor } from "@/lib/money";
import {
  getPublicPage,
  getPublicProduct,
  getPublicTheme,
  listPublicCategories,
  listPublicPages,
  listPublicProducts,
  PRODUCT_SORTS,
  type ProductSort,
  type PublicCategory,
  type PublicPage,
  type PublicPageLink,
  type PublicProduct,
  type PublicProductCard,
  type PublicProductPage,
  type PublicThemeConfig,
} from "@/server/modules/storefront";

/** Slug is the only identity input. Invalid or reserved words never reach the database. Memoized per request. */
export const loadPublicStore = cache(async (slug: string): Promise<Store | null> => {
  if (!isLookupSlug(slug)) return null;
  return getPublicStoreBySlug(await getDb(), slug);
});

/** Public origin used for canonical URLs: verified primary custom domain, else the platform address. Memoized per request. */
export const loadCanonicalBase = cache(async (store: Store): Promise<string | null> => canonicalOriginForStore(await getDb(), store));

export async function loadPublicSeo(store: Store, ref: PublicSeoRef): Promise<PublicSeo | null> {
  return getPublicSeo(await getDb(), store, ref);
}

export async function loadPublicRedirect(store: Store, path: string) {
  return findPublicRedirect(await getDb(), store, path);
}

export type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").toString();

export type ViewData =
  | { kind: "home"; categories: PublicCategory[]; latest: PublicProductCard[]; aboutTeaser: string }
  | { kind: "shop"; result: PublicProductPage; categories: PublicCategory[]; q: string; category: string; sort: ProductSort; minPrice: string; maxPrice: string }
  | { kind: "product"; product: PublicProduct; variantId: string; ordering: "open" | "no_payment"; /** Set only when shoppers can really use virtual try-on. */ tryOn?: { resultLabel: string } }
  | { kind: "cart" }
  | { kind: "checkout" }
  | { kind: "order"; orderNumber: string; token: string }
  | { kind: "page"; page: PublicPage }
  | { kind: "blog"; items: PublicPostCard[]; page: number; totalPages: number }
  | { kind: "post"; post: PublicPostFull };

/** The homepage design in effect: the published version for shoppers, the saved draft for the authenticated preview. */
export interface DesignInEffect {
  pack: DesignPack;
  config: HomeConfig;
  /** Only loaded for the home view. */
  data?: HomeData;
}

export interface Loaded {
  theme: PublicThemeConfig;
  pages: PublicPageLink[];
  /** True when the store has something to read on its blog (a Blog link is shown only then). */
  hasBlog: boolean;
  view: ViewData;
  design: DesignInEffect | null;
  /** Options for the "Add" buttons of the listed products; only while the store takes orders. */
  quick?: Record<string, QuickBuy>;
}

/** "Add" on cards is offered only on the live store and only when a payment method is on. */
export async function loadCardQuick(store: Store, slugs: string[]): Promise<Record<string, QuickBuy> | undefined> {
  if (slugs.length === 0) return undefined;
  const db = await getDb();
  const [methods, quick] = await Promise.all([getPublicPaymentMethods(db, store), loadQuickBuy(db, store, slugs)]);
  return methods.cod || methods.online ? quick : undefined;
}

/** Returns null for an unknown route (caller responds 404). Reads are bounded and tenant+store scoped. */
export async function loadStorefrontView(store: Store, segments: string[], sp: SearchParams, opts: { preview?: boolean } = {}): Promise<Loaded | null> {
  const db = await getDb();
  const [first, second, ...rest] = segments;
  if (rest.length > 0) return null;
  const known =
    segments.length === 0 || (first === "shop" && !second) || ((first === "cart" || first === "checkout") && !second) || first === "order" || (first === "products" && second) || (first === "pages" && second) || first === "blog";
  if (!known) return null;

  // `preview` is true only on the authenticated preview route (store resolved with getStore). Shoppers never get the draft.
  const [theme, pages, found, hasBlog] = await Promise.all([
    getPublicTheme(db, store),
    listPublicPages(db, store),
    opts.preview ? getPreviewHome(db, store) : getPublishedHome(db, store),
    opts.preview ? Promise.resolve(true) : hasPublicPosts(db, store),
  ]);
  const design: DesignInEffect | null = found ? { pack: found.pack, config: found.config } : null;

  if (segments.length === 0) {
    const [categories, latest, about] = await Promise.all([
      listPublicCategories(db, store),
      listPublicProducts(db, store, { pageSize: 8, sort: "newest" }),
      getPublicPage(db, store, "about"),
    ]);
    if (design) design.data = await loadHomeData(db, store, design.pack, design.config);
    const d = design?.data;
    const cards = d ? [...d.latest, ...d.newArrivals, ...d.bestSellers, ...Object.values(d.chosen), ...Object.values(d.byCategory).flat()] : latest.items;
    const quick = opts.preview ? undefined : await loadCardQuick(store, cards.map((c) => c.slug));
    return { theme, pages, hasBlog, design, quick, view: { kind: "home", categories, latest: latest.items, aboutTeaser: about ? firstParagraph(about.body) : "" } };
  }
  if (first === "cart") return { theme, pages, hasBlog, design, view: { kind: "cart" } };
  if (first === "checkout") return { theme, pages, hasBlog, design, view: { kind: "checkout" } };
  if (first === "order") {
    // /order/<token> is the buyer's private link; /order alone is the "find my order" fallback form.
    const token = second ? decodeSeg(second) : "";
    if (second && !/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
    return { theme, pages, hasBlog, design, view: { kind: "order", orderNumber: one(sp.n).trim().replace(/[^0-9]/g, "").slice(0, 9), token } };
  }
  if (first === "shop") {
    const sortRaw = one(sp.sort);
    const sort = (PRODUCT_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as ProductSort) : "newest";
    const q = one(sp.q).trim().slice(0, 80);
    const category = one(sp.category).trim().toLowerCase().slice(0, 80);
    // Price range is typed in the store currency (major units). Anything unparseable is ignored, never guessed.
    const price = (raw: string) => {
      const text = raw.trim().slice(0, 12);
      const minor = text ? parseMajorToMinor(text, store.currency ?? "") : null;
      return minor !== null && minor >= 0 ? { text, minor } : { text: "", minor: undefined };
    };
    const lo = price(one(sp.min));
    const hi = price(one(sp.max));
    const [result, categories] = await Promise.all([
      listPublicProducts(db, store, { q, category, sort, minPriceMinor: lo.minor, maxPriceMinor: hi.minor, page: Number.parseInt(one(sp.page), 10) || 1, pageSize: 24 }),
      listPublicCategories(db, store),
    ]);
    const quick = opts.preview ? undefined : await loadCardQuick(store, result.items.map((c) => c.slug));
    return { theme, pages, hasBlog, design, quick, view: { kind: "shop", result, categories, q, category, sort, minPrice: lo.text, maxPrice: hi.text } };
  }
  if (first === "products") {
    const product = await getPublicProduct(db, store, decodeSeg(second!));
    if (!product) return null;
    const wanted = one(sp.variant);
    const variantId = product.variants.find((v) => v.id === wanted)?.id ?? (product.variants.find((v) => v.availability !== "sold_out") ?? product.variants[0]!).id;
    const [methods, tryOnLive] = await Promise.all([getPublicPaymentMethods(db, store), opts.preview ? false : isTryOnLive(db, store)]);
    return {
      theme,
      pages,
      hasBlog,
      design,
      view: { kind: "product", product, variantId, ordering: methods.cod || methods.online ? "open" : "no_payment", ...(tryOnLive ? { tryOn: { resultLabel: TRY_ON_RESULT_LABEL } } : {}) },
    };
  }
  if (first === "blog") {
    if (!second) {
      const result = opts.preview ? await previewListPosts(db, store) : await listPublicPosts(db, store, { page: Number.parseInt(one(sp.page), 10) || 1 });
      return { theme, pages, hasBlog, design, view: { kind: "blog", items: result.items, page: result.page, totalPages: result.totalPages } };
    }
    const post = opts.preview ? await previewGetPost(db, store, decodeSeg(second)) : await getPublicPost(db, store, decodeSeg(second));
    if (!post) return null;
    return { theme, pages, hasBlog, design, view: { kind: "post", post } };
  }
  const page = await getPublicPage(db, store, decodeSeg(second!));
  if (!page) return null;
  return { theme, pages, hasBlog, design, view: { kind: "page", page } };
}

function decodeSeg(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
}

/** Host (custom domain) lookup: only a VERIFIED domain resolves. Memoized per request. */
export const loadStoreByHost = cache(async (hostname: string) => resolvePublicHost(await getDb(), hostname));
