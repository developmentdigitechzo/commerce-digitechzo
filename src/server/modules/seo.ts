/**
 * SEO foundation (Growth Studio phase A): per-entity metadata, redirects, sitemap and robots.txt.
 *
 * Merchant functions authorize `seo.manage`, resolve the store through the tenant-scoped getStore and scope every
 * query by tenant AND store. Public functions take a PublicStoreRef derived from the slug/host only.
 * Nothing here invents ranking, search volume or traffic figures.
 */
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { blogPosts, categories, products, seoMeta, storeDomains, storePages, storeRedirects, stores, variants, type SeoEntityType, type SeoMeta, type Store, type StoreRedirect } from "@/server/db/schema";
import { SEO_ENTITY_TYPES, SEO_ROBOTS } from "@/server/db/schema-seo";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { META_DESCRIPTION_MAX, META_TITLE_MAX } from "@/lib/seo-preview";
import { MAX_REDIRECTS_PER_STORE, checkRedirectGraph, normalizeFromPath, normalizeToPath } from "@/lib/redirect-rules";
import { getAppUrl } from "@/lib/app-url";
import { hostOfUrl, validateHostname } from "@/lib/hostname";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { platformHostOf } from "./domains";
import { sellableVariantJoin } from "./storefront";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";
import type { PublicStoreRef } from "./storefront";

export const MAX_SITEMAP_URLS = 5000;
/** Bounds for the merchant list (work is bounded; "truncated" tells the UI there is more). */
const LIST_PRODUCTS = 200;
const LIST_CATEGORIES = 100;
const LIST_PAGES = 50;

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
/**
 * Invisible formatting characters that can reorder or hide text in search results and social cards: bidi embeddings,
 * overrides and isolates (U+202A-202E, U+2066-2069), LRM/RLM, zero-width space, word joiner and invisible operators
 * (U+2060-2064), soft hyphen, Mongolian vowel separator, Hangul filler and BOM. Zero-width
 * joiner/non-joiner (U+200C/200D) stay allowed: Indic and Persian scripts need them.
 */
const INVISIBLE_FORMAT = /[\u00AD\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF]/;
const text = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .refine((v) => v.isWellFormed(), "Remove invalid or broken characters.")
    .refine((v) => !CONTROL.test(v), "Remove control characters.")
    .refine((v) => !INVISIBLE_FORMAT.test(v), "Remove hidden direction or zero-width characters.");

export const seoInput = z.object({
  entityType: z.enum(SEO_ENTITY_TYPES),
  entityId: z.uuid().nullable().optional(),
  metaTitle: text(META_TITLE_MAX, `Page title can be at most ${META_TITLE_MAX} characters.`),
  metaDescription: text(META_DESCRIPTION_MAX, `Description can be at most ${META_DESCRIPTION_MAX} characters.`),
  canonicalUrl: z.string().trim().max(2000).nullable().optional(),
  robots: z.enum(SEO_ROBOTS),
  ogTitle: text(META_TITLE_MAX, `Social title can be at most ${META_TITLE_MAX} characters.`),
  ogDescription: text(META_DESCRIPTION_MAX, `Social description can be at most ${META_DESCRIPTION_MAX} characters.`),
  ogImageUrl: z.string().trim().max(2000).nullable().optional(),
});
export type SeoInput = z.input<typeof seoInput>;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "seo.manage");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only DigiTechzo stores have a storefront.");
  return store;
}

const isLocalHost = (h: string) => h === "localhost" || h.endsWith(".localhost");

export interface CanonicalPolicy {
  /** Hosts where any path is acceptable: the platform address and VERIFIED custom domains of this store. */
  hosts: Set<string>;
  /** The app host is acceptable only for this store's own `/s/<slug>` path-mode tree. */
  appHost: string;
  appPathPrefix: string;
  allows(url: URL): boolean;
}

/** What a canonical URL may point at: the store's platform address, its verified custom domains, and its own `/s/<slug>` path on the app host. */
export async function allowedCanonicalHosts(db: Db, store: Pick<Store, "id" | "tenantId" | "slug">): Promise<CanonicalPolicy> {
  const hosts = new Set<string>();
  // Port rule: a canonical URL uses the default port, except where this deployment itself is configured with one
  // (a local `localhost:3000` platform address or APP_URL). Verified custom domains are always default-port.
  const ports = new Map<string, string>();
  const platform = platformHostOf(store.slug);
  if (platform) {
    const h = platform.replace(/:\d+$/, "");
    hosts.add(h);
    ports.set(h, platform.match(/:(\d+)$/)?.[1] ?? "");
  }
  const appUrl = getAppUrl();
  const appHost = hostOfUrl(appUrl);
  let appPort = "";
  try {
    appPort = appUrl ? new URL(appUrl).port : "";
  } catch {
    appPort = "";
  }
  const appPathPrefix = store.slug ? `/s/${store.slug}` : "";
  const rows = await db
    .select({ hostname: storeDomains.hostname })
    .from(storeDomains)
    .where(and(eq(storeDomains.tenantId, store.tenantId), eq(storeDomains.storeId, store.id), eq(storeDomains.dnsStatus, "verified")));
  for (const r of rows) {
    hosts.add(r.hostname);
    ports.set(r.hostname, "");
  }
  const portOk = (url: URL, expected: string) => url.port === "" ? expected === "" || (url.protocol === "https:" && expected === "443") || (url.protocol === "http:" && expected === "80") : url.port === expected;
  return {
    hosts,
    appHost,
    appPathPrefix,
    allows(url) {
      const h = url.hostname.toLowerCase();
      if (hosts.has(h)) return portOk(url, ports.get(h) ?? "");
      if (appHost && h === appHost && appPathPrefix) {
        if (!portOk(url, appPort)) return false;
        const p = url.pathname.toLowerCase();
        return p === appPathPrefix || p.startsWith(`${appPathPrefix}/`);
      }
      return false;
    },
  };
}

function httpsUrl(raw: string, label: string, policy?: CanonicalPolicy): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new DomainError("validation", "Please correct the highlighted fields.", { [label]: "Enter a full address starting with https://." });
  }
  const okScheme = u.protocol === "https:" || (u.protocol === "http:" && isLocalHost(u.hostname));
  if (!okScheme) throw new DomainError("validation", "Please correct the highlighted fields.", { [label]: "The address must start with https://." });
  if (u.username || u.password) throw new DomainError("validation", "Please correct the highlighted fields.", { [label]: "The address cannot contain a username or password." });
  if (u.hash) throw new DomainError("validation", "Please correct the highlighted fields.", { [label]: "Remove the “#” part of the address." });
  if (policy && !policy.allows(u)) {
    throw new DomainError("validation", "Please correct the highlighted fields.", {
      [label]: "The canonical address must use this store's own address or one of its verified custom domains.",
    });
  }
  return u.toString();
}

/** Social image: https only, on a public hostname (no localhost, IP literal, single-label or reserved-ending host). */
function ogImage(raw: string): string {
  const bad = (msg: string) => new DomainError("validation", "Please correct the highlighted fields.", { ogImageUrl: msg });
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw bad("Enter a full address starting with https://.");
  }
  if (u.protocol !== "https:") throw bad("The image address must start with https://.");
  if (u.username || u.password) throw bad("The address cannot contain a username or password.");
  if (u.hash) throw bad("Remove the “#” part of the address.");
  if (!validateHostname(u.hostname).ok) throw bad("The image must be hosted on a public website address, not localhost or a number address.");
  return u.toString();
}

/** Confirms the entity belongs to this tenant AND store; returns a display name. */
async function entityName(db: Db, store: Store, type: SeoEntityType, id: string | null): Promise<string> {
  const scope = (t: { tenantId: unknown; storeId: unknown }) => and(eq(t.tenantId as never, store.tenantId), eq(t.storeId as never, store.id));
  if (type === "home") {
    if (id) throw new DomainError("validation", "The home page has no id.");
    return "Home page";
  }
  if (!id) throw new DomainError("validation", "Choose which page this is for.");
  if (type === "blog_post") throw new DomainError("validation", "Search settings for blog posts are not available here. Edit them on the post itself.");
  if (type === "product") {
    const [r] = await db.select({ n: products.name }).from(products).where(and(scope(products), eq(products.id, id))).limit(1);
    if (!r) throw new DomainError("not_found", "Product not found.");
    return r.n;
  }
  if (type === "category") {
    const [r] = await db.select({ n: categories.name }).from(categories).where(and(scope(categories), eq(categories.id, id))).limit(1);
    if (!r) throw new DomainError("not_found", "Category not found.");
    return r.n;
  }
  const [r] = await db.select({ n: storePages.title }).from(storePages).where(and(scope(storePages), eq(storePages.id, id))).limit(1);
  if (!r) throw new DomainError("not_found", "Page not found.");
  return r.n;
}

export async function upsertSeoMeta(db: Db, ctx: TenantContext, storeId: string, input: SeoInput): Promise<SeoMeta> {
  const store = await nativeStore(db, ctx, storeId);
  const data = parse(seoInput, input);
  const entityId = data.entityId ?? null;
  await entityName(db, store, data.entityType, entityId);
  const canonical = data.canonicalUrl ? httpsUrl(data.canonicalUrl, "canonicalUrl", await allowedCanonicalHosts(db, store)) : null;
  const ogImageUrl = data.ogImageUrl ? ogImage(data.ogImageUrl) : null;
  const values = {
    metaTitle: data.metaTitle,
    metaDescription: data.metaDescription,
    canonicalUrl: canonical,
    robots: data.robots,
    ogTitle: data.ogTitle,
    ogDescription: data.ogDescription,
    ogImageUrl,
    updatedAt: new Date(),
  };
  const [row] = await db
    .insert(seoMeta)
    .values({ tenantId: ctx.tenantId, storeId: store.id, entityType: data.entityType, entityId, ...values })
    .onConflictDoUpdate({ target: [seoMeta.storeId, seoMeta.entityType, seoMeta.entityId], set: values, setWhere: eq(seoMeta.tenantId, ctx.tenantId) })
    .returning();
  if (!row) throw new DomainError("conflict", "Could not save. Refresh and try again.");
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "seo.updated",
    targetType: "seo_meta",
    targetId: row.id,
    summary: { entityType: data.entityType, robots: data.robots },
  });
  return row;
}

export async function getSeoMeta(db: Db, ctx: TenantContext, storeId: string, entityType: SeoEntityType, entityId: string | null): Promise<SeoMeta | null> {
  const store = await nativeStore(db, ctx, storeId);
  const [row] = await db
    .select()
    .from(seoMeta)
    .where(
      and(
        eq(seoMeta.tenantId, ctx.tenantId),
        eq(seoMeta.storeId, store.id),
        eq(seoMeta.entityType, entityType),
        entityId === null ? isNull(seoMeta.entityId) : eq(seoMeta.entityId, z.uuid().safeParse(entityId).success ? entityId : "00000000-0000-0000-0000-000000000000"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------------------ SEO status list */

export interface SeoEntityStatus {
  entityType: SeoEntityType;
  entityId: string | null;
  name: string;
  /** Path on the store, e.g. /products/red-scarf. */
  path: string;
  hasTitle: boolean;
  hasDescription: boolean;
  robots: "index" | "noindex";
  /** Product/category/page entities that shoppers cannot see yet (draft products, unpublished pages). */
  public: boolean;
}

export interface SeoStatusList {
  store: Store;
  entities: SeoEntityStatus[];
  /** True when a list was cut at its safety bound. */
  truncated: boolean;
  missingTitles: number;
  missingDescriptions: number;
}

export async function listSeoStatus(db: Db, ctx: TenantContext, storeId: string): Promise<SeoStatusList> {
  const store = await nativeStore(db, ctx, storeId);
  const scope = (t: { tenantId: never; storeId: never }) => and(eq(t.tenantId, ctx.tenantId), eq(t.storeId, store.id));
  const [metaRows, prods, cats, pages] = await Promise.all([
    db.select().from(seoMeta).where(scope(seoMeta as never)).limit(2000),
    db.select({ id: products.id, name: products.name, slug: products.slug, status: products.status }).from(products).where(scope(products as never)).orderBy(desc(products.updatedAt), asc(products.id)).limit(LIST_PRODUCTS + 1),
    db.select({ id: categories.id, name: categories.name, slug: categories.slug }).from(categories).where(and(scope(categories as never), isNull(categories.archivedAt))).orderBy(asc(categories.name)).limit(LIST_CATEGORIES + 1),
    db.select({ id: storePages.id, title: storePages.title, slug: storePages.slug, published: storePages.published }).from(storePages).where(scope(storePages as never)).orderBy(asc(storePages.sort), asc(storePages.title)).limit(LIST_PAGES + 1),
  ]);
  const byKey = new Map(metaRows.map((m) => [`${m.entityType}:${m.entityId ?? ""}`, m]));
  const mk = (entityType: SeoEntityType, entityId: string | null, name: string, path: string, pub: boolean): SeoEntityStatus => {
    const m = byKey.get(`${entityType}:${entityId ?? ""}`);
    return { entityType, entityId, name, path, hasTitle: Boolean(m?.metaTitle), hasDescription: Boolean(m?.metaDescription), robots: m?.robots ?? "index", public: pub };
  };
  const entities: SeoEntityStatus[] = [
    mk("home", null, "Home page", "/", true),
    ...cats.slice(0, LIST_CATEGORIES).map((c) => mk("category", c.id, c.name, `/shop?category=${c.slug}`, true)),
    ...pages.slice(0, LIST_PAGES).map((p) => mk("page", p.id, p.title, `/pages/${p.slug}`, p.published)),
    ...prods.slice(0, LIST_PRODUCTS).map((p) => mk("product", p.id, p.name, `/products/${p.slug}`, p.status === "active")),
  ];
  return {
    store,
    entities,
    truncated: prods.length > LIST_PRODUCTS || cats.length > LIST_CATEGORIES || pages.length > LIST_PAGES,
    missingTitles: entities.filter((e) => !e.hasTitle).length,
    missingDescriptions: entities.filter((e) => !e.hasDescription).length,
  };
}

/** Name and automatic fallbacks of one entity for the editor preview (tenant+store scoped). */
export async function getSeoEntityContext(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  entityType: SeoEntityType,
  entityId: string | null,
): Promise<{ name: string; path: string; fallbackTitle: string; fallbackDescription: string }> {
  const store = await nativeStore(db, ctx, storeId);
  const name = await entityName(db, store, entityType, entityId);
  if (entityType === "home") return { name, path: "/", fallbackTitle: store.name, fallbackDescription: `Shop ${store.name}.` };
  if (entityType === "product") {
    const [p] = await db.select({ slug: products.slug, description: products.description }).from(products).where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, store.id), eq(products.id, entityId!))).limit(1);
    return { name, path: `/products/${p?.slug ?? ""}`, fallbackTitle: `${name} · ${store.name}`, fallbackDescription: (p?.description ?? "").slice(0, 160) || `${name} from ${store.name}.` };
  }
  if (entityType === "category") {
    const [c] = await db.select({ slug: categories.slug }).from(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, store.id), eq(categories.id, entityId!))).limit(1);
    return { name, path: `/shop?category=${c?.slug ?? ""}`, fallbackTitle: `${name} · ${store.name}`, fallbackDescription: `Browse ${name.toLowerCase()} at ${store.name}.` };
  }
  const [pg] = await db.select({ slug: storePages.slug, body: storePages.body }).from(storePages).where(and(eq(storePages.tenantId, ctx.tenantId), eq(storePages.storeId, store.id), eq(storePages.id, entityId!))).limit(1);
  return { name, path: `/pages/${pg?.slug ?? ""}`, fallbackTitle: `${name} · ${store.name}`, fallbackDescription: (pg?.body ?? "").replace(/\s+/g, " ").slice(0, 160) || `${name} at ${store.name}.` };
}

/* ------------------------------------------------------------------ redirects */

export async function listRedirects(db: Db, ctx: TenantContext, storeId: string): Promise<StoreRedirect[]> {
  const store = await nativeStore(db, ctx, storeId);
  return db
    .select()
    .from(storeRedirects)
    .where(and(eq(storeRedirects.tenantId, ctx.tenantId), eq(storeRedirects.storeId, store.id)))
    .orderBy(asc(storeRedirects.fromPath))
    .limit(MAX_REDIRECTS_PER_STORE);
}

const redirectInput = z.object({ fromPath: z.string(), toPath: z.string(), status: z.union([z.literal(301), z.literal(302)]).default(301) });
export type RedirectInput = z.input<typeof redirectInput>;

function validateRedirect(existing: StoreRedirect[], raw: RedirectInput) {
  const data = parse(redirectInput, raw);
  const from = normalizeFromPath(data.fromPath);
  if (!from.ok) throw new DomainError("validation", "Please correct the highlighted fields.", { fromPath: from.error });
  const to = normalizeToPath(data.toPath);
  if (!to.ok) throw new DomainError("validation", "Please correct the highlighted fields.", { toPath: to.error });
  if (existing.some((e) => e.fromPath === from.path)) throw new DomainError("conflict", "A redirect for this old path already exists.", { fromPath: "A redirect for this old path already exists." });
  const graphError = checkRedirectGraph(existing, { fromPath: from.path, toPath: to.path });
  if (graphError) throw new DomainError("validation", "Please correct the highlighted fields.", { toPath: graphError });
  return { fromPath: from.path, toPath: to.path, status: data.status };
}

export async function createRedirect(db: Db, ctx: TenantContext, storeId: string, input: RedirectInput): Promise<StoreRedirect> {
  const store = await nativeStore(db, ctx, storeId);
  // Lock the store row, then read + check + insert: two concurrent creates cannot both pass the 500 cap or the loop check.
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.select({ id: stores.id }).from(stores).where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, store.id))).for("no key update");
    const existing = await t.select().from(storeRedirects).where(and(eq(storeRedirects.tenantId, ctx.tenantId), eq(storeRedirects.storeId, store.id))).limit(MAX_REDIRECTS_PER_STORE + 1);
    const v = validateRedirect(existing, input);
    const [row] = await t.insert(storeRedirects).values({ tenantId: ctx.tenantId, storeId: store.id, ...v }).onConflictDoNothing({ target: [storeRedirects.storeId, storeRedirects.fromPath] }).returning();
    if (!row) throw new DomainError("conflict", "A redirect for this old path already exists.", { fromPath: "A redirect for this old path already exists." });
    await recordAudit(t, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: "seo.redirect_created", targetType: "store_redirect", targetId: row.id, summary: { status: row.status } });
    return row;
  });
}

export async function deleteRedirect(db: Db, ctx: TenantContext, storeId: string, redirectId: string): Promise<void> {
  const store = await nativeStore(db, ctx, storeId);
  if (!z.uuid().safeParse(redirectId).success) throw new DomainError("not_found", "Redirect not found.");
  const rows = await db.delete(storeRedirects).where(and(eq(storeRedirects.tenantId, ctx.tenantId), eq(storeRedirects.storeId, store.id), eq(storeRedirects.id, redirectId))).returning({ id: storeRedirects.id });
  if (rows.length === 0) throw new DomainError("not_found", "Redirect not found.");
  await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: "seo.redirect_deleted", targetType: "store_redirect", targetId: redirectId });
}

/* ---------------------------------------------------------------- public reads */

export interface PublicSeo {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string | null;
  robots: "index" | "noindex";
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string | null;
}

export type PublicSeoRef = { kind: "home" } | { kind: "product" | "category" | "page"; slug: string };

/** SEO fields for a public page. Only fields meant for crawlers; no ids. NO authentication: store comes from the slug/host. */
export async function getPublicSeo(db: Db, store: PublicStoreRef & Pick<Store, "slug">, ref: PublicSeoRef): Promise<PublicSeo | null> {
  const base = and(eq(seoMeta.tenantId, store.tenantId), eq(seoMeta.storeId, store.id));
  let row: SeoMeta | undefined;
  if (ref.kind === "home") {
    [row] = await db.select().from(seoMeta).where(and(base, eq(seoMeta.entityType, "home"))).limit(1);
  } else {
    const target =
      ref.kind === "product"
        ? { table: products, slug: products.slug }
        : ref.kind === "category"
          ? { table: categories, slug: categories.slug }
          : { table: storePages, slug: storePages.slug };
    const t = target.table;
    [row] = await db
      .select({ m: seoMeta })
      .from(seoMeta)
      .innerJoin(t, and(eq(t.id, seoMeta.entityId), eq(t.tenantId, seoMeta.tenantId), eq(t.storeId, seoMeta.storeId)))
      .where(and(base, eq(seoMeta.entityType, ref.kind), eq(target.slug, ref.slug.toLowerCase())))
      .limit(1)
      .then((r) => r.map((x) => x.m));
  }
  if (!row) return null;
  let canonicalUrl = row.canonicalUrl;
  if (canonicalUrl) {
    // A verified domain may have been removed since the canonical was saved: re-check, never emit a stale host.
    const policy = await allowedCanonicalHosts(db, { id: store.id, tenantId: store.tenantId, slug: store.slug });
    try {
      if (!policy.allows(new URL(canonicalUrl))) canonicalUrl = null;
    } catch {
      canonicalUrl = null;
    }
  }
  return { metaTitle: row.metaTitle, metaDescription: row.metaDescription, canonicalUrl, robots: row.robots, ogTitle: row.ogTitle, ogDescription: row.ogDescription, ogImageUrl: row.ogImageUrl };
}

/** Plain notes for a redirect that is saved but will not do what the merchant expects. Never blocks: a page may be added later. */
export async function redirectNotes(db: Db, store: PublicStoreRef, r: Pick<StoreRedirect, "fromPath" | "toPath">): Promise<string[]> {
  const shows = async (path: string): Promise<boolean> => {
    const [first, second, third] = path.split("?")[0]!.split("/").filter(Boolean);
    if (third && first !== "account") return false;
    if (!first) return true;
    if (!second) return ["shop", "cart", "checkout", "order", "blog", "account"].includes(first);
    if (first === "account" || first === "order") return true;
    const of = <T extends { slug: string }>(rows: T[]) => rows.length > 0;
    if (first === "products") return of(await db.select({ slug: products.slug }).from(products).innerJoin(variants, sellableVariantJoin()).where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), eq(products.slug, second), eq(products.status, "active"))).limit(1));
    if (first === "pages") return of(await db.select({ slug: storePages.slug }).from(storePages).where(and(eq(storePages.tenantId, store.tenantId), eq(storePages.storeId, store.id), eq(storePages.slug, second), eq(storePages.published, true))).limit(1));
    if (first === "blog") return of(await db.select({ slug: blogPosts.slug }).from(blogPosts).where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.slug, second), eq(blogPosts.status, "published"))).limit(1));
    return false;
  };
  const notes: string[] = [];
  if (await shows(r.fromPath)) notes.push(`${r.fromPath} still shows a page, so visitors stay there until you remove or rename that page.`);
  if (!(await shows(r.toPath)) && !(await findPublicRedirect(db, store, r.toPath.split("?")[0]!))) notes.push(`${r.toPath} does not show a page yet, so visitors will see "page not found". Check the new path.`);
  return notes;
}

/** Redirect for an unknown public path, or null. Path is the request path without the store base path. */
export async function findPublicRedirect(db: Db, store: PublicStoreRef, path: string): Promise<{ toPath: string; status: 301 | 302 } | null> {
  const p = normalizeFromPath(path.length > 1 ? path.replace(/\/+$/, "") : path);
  if (!p.ok) return null;
  const [row] = await db
    .select({ toPath: storeRedirects.toPath, status: storeRedirects.status })
    .from(storeRedirects)
    .where(and(eq(storeRedirects.tenantId, store.tenantId), eq(storeRedirects.storeId, store.id), eq(storeRedirects.fromPath, p.path)))
    .limit(1);
  return row ? { toPath: row.toPath, status: row.status === 302 ? 302 : 301 } : null;
}

/* ------------------------------------------------------------ sitemap + robots */

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export interface SitemapEntry {
  loc: string;
  lastmod: Date;
}

/** URLs of a published, open store. Returns null when the store is not open (the route answers 404). */
export async function listSitemapEntries(db: Db, store: Store, origin: string): Promise<SitemapEntry[] | null> {
  if (store.status !== "active" || store.mode !== "native") return null;
  const base = origin.replace(/\/+$/, "");
  // noindex is excluded IN SQL (NOT EXISTS), never via a loaded set: a store with thousands of noindex rows must not
  // silently lose exclusions to a row limit.
  const noindexed = (type: SeoEntityType, idCol: unknown) =>
    sql`not exists (select 1 from ${seoMeta} where ${seoMeta.tenantId} = ${store.tenantId} and ${seoMeta.storeId} = ${store.id} and ${seoMeta.entityType} = ${type} and ${seoMeta.entityId} = ${idCol} and ${seoMeta.robots} = 'noindex')`;
  const [homeNoindex] = await db
    .select({ id: seoMeta.id })
    .from(seoMeta)
    .where(and(eq(seoMeta.tenantId, store.tenantId), eq(seoMeta.storeId, store.id), eq(seoMeta.entityType, "home"), eq(seoMeta.robots, "noindex")))
    .limit(1);

  const sellable = sql`exists (select 1 from ${variants} where ${variants.tenantId} = ${products.tenantId} and ${variants.storeId} = ${products.storeId} and ${variants.productId} = ${products.id} and ${variants.archivedAt} is null and coalesce(${variants.priceOverrideMinor}, ${products.basePriceMinor}) > 0)`;
  const [pageRows, catRows, prodRows, blogRows] = await Promise.all([
    db
      .select({ id: storePages.id, slug: storePages.slug, updatedAt: storePages.updatedAt })
      .from(storePages)
      .where(and(eq(storePages.tenantId, store.tenantId), eq(storePages.storeId, store.id), eq(storePages.published, true), noindexed("page", storePages.id)))
      .orderBy(asc(storePages.sort), asc(storePages.slug))
      .limit(MAX_SITEMAP_URLS),
    db
      .select({ id: categories.id, slug: categories.slug, updatedAt: sql<Date>`greatest(${categories.updatedAt}, max(${products.updatedAt}))`.mapWith((v) => new Date(v as string)) })
      .from(categories)
      .innerJoin(products, and(eq(products.tenantId, categories.tenantId), eq(products.storeId, categories.storeId), eq(products.categoryId, categories.id), eq(products.status, "active"), sellable))
      .where(and(eq(categories.tenantId, store.tenantId), eq(categories.storeId, store.id), isNull(categories.archivedAt), noindexed("category", categories.id)))
      .groupBy(categories.id)
      .orderBy(asc(categories.slug))
      .limit(MAX_SITEMAP_URLS),
    db
      .select({ id: products.id, slug: products.slug, updatedAt: products.updatedAt })
      .from(products)
      .where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), eq(products.status, "active"), sellable, noindexed("product", products.id)))
      .orderBy(desc(products.updatedAt), asc(products.id))
      .limit(MAX_SITEMAP_URLS),
    db
      .select({ slug: blogPosts.slug, updatedAt: blogPosts.updatedAt })
      .from(blogPosts)
      .where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.status, "published")))
      .orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id))
      .limit(1000),
  ]);

  const entries: SitemapEntry[] = [];
  if (!homeNoindex) entries.push({ loc: `${base}/`, lastmod: store.updatedAt });
  entries.push({ loc: `${base}/shop`, lastmod: store.updatedAt });
  for (const c of catRows) entries.push({ loc: `${base}/shop?category=${encodeURIComponent(c.slug)}`, lastmod: c.updatedAt });
  for (const p of pageRows) entries.push({ loc: `${base}/pages/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt });
  for (const p of prodRows) entries.push({ loc: `${base}/products/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt });
  if (blogRows.length > 0) {
    entries.push({ loc: `${base}/blog`, lastmod: blogRows.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), blogRows[0]!.updatedAt) });
    for (const p of blogRows) entries.push({ loc: `${base}/blog/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt });
  }
  return entries.slice(0, MAX_SITEMAP_URLS);
}

export function renderSitemapXml(entries: SitemapEntry[]): string {
  const body = entries.map((e) => `  <url><loc>${xmlEscape(e.loc)}</loc><lastmod>${e.lastmod.toISOString()}</lastmod></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/** robots.txt text. A store that is not open reveals nothing and disallows everything. */
export function renderRobotsTxt(opts: { open: boolean; origin: string; basePath: string }): string {
  if (!opts.open) return "User-agent: *\nDisallow: /\n";
  const bp = opts.basePath.replace(/\/+$/, "");
  return [
    "User-agent: *",
    "Allow: /",
    `Disallow: ${bp}/cart`,
    `Disallow: ${bp}/checkout`,
    `Disallow: ${bp}/order`,
    ...(opts.origin ? [`Sitemap: ${opts.origin.replace(/\/+$/, "")}/sitemap.xml`] : []),
    "",
  ].join("\n");
}

