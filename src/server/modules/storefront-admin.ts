/**
 * Merchant-side storefront configuration (theme, sections, content pages).
 * Every function authorizes `storefront.manage`, resolves the store through the tenant-scoped getStore
 * (another tenant's id is `not_found`), scopes all queries by tenant AND store, and writes an audit row.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { products, storePages, storeThemes, variants, type Store, type StorePage } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { THEME_PRESET_KEYS, SECTION_KEYS } from "@/lib/storefront-themes";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { defaultThemeConfig, normalizeSections, type PublicThemeConfig } from "./storefront";
import { TEMPLATE_MARKER, provisionStorefrontDefaults, type ProvisionResult } from "./store-template";
import { visibleText, zodFieldErrors } from "./validation";

const noControl = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .refine((v) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v), "Remove control characters.");

export const themeInput = z.object({
  preset: z.enum(THEME_PRESET_KEYS, { error: "Choose a theme." }),
  tagline: noControl(120, "Tagline can be at most 120 characters.").refine((v) => !v.includes("\n"), "Tagline must be one line."),
  announcement: noControl(160, "Announcement can be at most 160 characters.").refine((v) => !v.includes("\n"), "Announcement must be one line."),
  sections: z
    .array(z.object({ key: z.enum(SECTION_KEYS), visible: z.boolean() }))
    .max(SECTION_KEYS.length)
    .refine((a) => new Set(a.map((s) => s.key)).size === a.length, "Each section can appear once."),
});
export type ThemeInput = z.input<typeof themeInput>;

export const pageInput = z.object({
  title: visibleText(2, 80, "Title must be at least 2 characters."),
  body: z.string().max(20_000, "Page text is too long (20,000 characters at most).").refine(
    (v) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v),
    "Remove control characters.",
  ),
  published: z.boolean(),
});
export type PageInput = z.input<typeof pageInput>;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "storefront.manage");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only DigiTechzo stores have a storefront.");
  return store;
}

export interface StorefrontAdminView {
  store: Store;
  theme: PublicThemeConfig;
  themeSaved: boolean;
  pages: StorePage[];
  /** Active products that are actually visible to shoppers (have a sellable variant). */
  visibleProducts: number;
  activeProducts: number;
}

export async function getStorefrontAdminView(db: Db, ctx: TenantContext, storeId: string): Promise<StorefrontAdminView> {
  const store = await nativeStore(db, ctx, storeId);
  const [t] = await db
    .select()
    .from(storeThemes)
    .where(and(eq(storeThemes.tenantId, ctx.tenantId), eq(storeThemes.storeId, store.id)))
    .limit(1);
  const pages = await db
    .select()
    .from(storePages)
    .where(and(eq(storePages.tenantId, ctx.tenantId), eq(storePages.storeId, store.id)))
    .orderBy(asc(storePages.sort), asc(storePages.title))
    .limit(50);
  const [active] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(products)
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, store.id), eq(products.status, "active")));
  const [visible] = await db
    .select({ n: sql<number>`count(distinct ${products.id})`.mapWith(Number) })
    .from(products)
    .innerJoin(
      variants,
      and(
        eq(variants.tenantId, products.tenantId),
        eq(variants.storeId, products.storeId),
        eq(variants.productId, products.id),
        sql`${variants.archivedAt} is null`,
        sql`coalesce(${variants.priceOverrideMinor}, ${products.basePriceMinor}) > 0`,
      ),
    )
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, store.id), eq(products.status, "active")));
  const theme: PublicThemeConfig = t
    ? {
        preset: (THEME_PRESET_KEYS as readonly string[]).includes(t.preset) ? (t.preset as PublicThemeConfig["preset"]) : "classic",
        tagline: t.tagline,
        announcement: t.announcement,
        sections: normalizeSections(t.sections),
      }
    : defaultThemeConfig();
  return { store, theme, themeSaved: Boolean(t), pages, visibleProducts: visible?.n ?? 0, activeProducts: active?.n ?? 0 };
}

export async function updateStorefrontTheme(db: Db, ctx: TenantContext, storeId: string, input: ThemeInput): Promise<PublicThemeConfig> {
  const store = await nativeStore(db, ctx, storeId);
  const data = parse(themeInput, input);
  const values = { preset: data.preset, tagline: data.tagline, announcement: data.announcement, sections: data.sections, updatedAt: new Date() };
  await db
    .insert(storeThemes)
    .values({ tenantId: ctx.tenantId, storeId: store.id, ...values })
    .onConflictDoUpdate({ target: storeThemes.storeId, set: values, setWhere: eq(storeThemes.tenantId, ctx.tenantId) });
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "storefront.theme_updated",
    targetType: "store",
    targetId: store.id,
    summary: { preset: data.preset },
  });
  return { preset: data.preset, tagline: data.tagline, announcement: data.announcement, sections: normalizeSections(data.sections) };
}

export function templateTextRemains(body: string): boolean {
  return body.toUpperCase().includes(TEMPLATE_MARKER.toUpperCase());
}

export async function updateStorePage(db: Db, ctx: TenantContext, storeId: string, pageId: string, input: PageInput): Promise<StorePage> {
  const store = await nativeStore(db, ctx, storeId);
  if (!z.uuid().safeParse(pageId).success) throw new DomainError("not_found", "Page not found.");
  const data = parse(pageInput, input);
  if (data.published && !data.body.trim()) {
    throw new DomainError("validation", "Please correct the highlighted fields.", { body: "Write some content before publishing this page." });
  }
  if (data.published && templateTextRemains(data.body)) {
    throw new DomainError("validation", "Please correct the highlighted fields.", {
      body: `Replace the ${TEMPLATE_MARKER} placeholder text with your own wording, and review it with your own advisor, before publishing.`,
    });
  }
  const [row] = await db
    .update(storePages)
    .set({ title: data.title, body: data.body, published: data.published, updatedAt: new Date() })
    .where(and(eq(storePages.tenantId, ctx.tenantId), eq(storePages.storeId, store.id), eq(storePages.id, pageId)))
    .returning();
  if (!row) throw new DomainError("not_found", "Page not found.");
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "storefront.page_updated",
    targetType: "store_page",
    targetId: row.id,
    summary: { slug: row.slug, published: row.published },
  });
  return row;
}

/** Re-creates any missing template defaults (theme row, categories, pages). Never overwrites merchant edits. */
export async function reapplyStorefrontDefaults(db: Db, ctx: TenantContext, storeId: string): Promise<ProvisionResult> {
  const store = await nativeStore(db, ctx, storeId);
  const result = await db.transaction(async (tx) => provisionStorefrontDefaults(tx as unknown as Db, store));
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: store.id,
    actorType: "user",
    actorId: ctx.userId,
    action: "storefront.defaults_reapplied",
    targetType: "store",
    targetId: store.id,
    summary: { ...result },
  });
  return result;
}
