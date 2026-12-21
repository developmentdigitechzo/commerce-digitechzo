import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { products, storeCommerceReviews, storeCommerceSettings, storePages, stores, tenants, type Store } from "@/server/db/schema";
import { onlinePaymentProviderId } from "@/server/payments";
import { isSupportedCountry, isSupportedCurrency, isSupportedTimezone } from "@/lib/locale-options";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { slugify } from "./store-slug";
import { provisionStoreTemplate } from "./store-template";
import { DomainError } from "./errors";
import { assertTransition, storeTransitions } from "./state-machines";
import { visibleText, zodFieldErrors } from "./validation";

export const storeProfileSchema = z.object({
  name: visibleText(2, 80, "Store name must be at least 2 characters."),
  country: z.string().trim().refine(isSupportedCountry, "Choose a supported country."),
  currency: z.string().trim().toUpperCase().refine(isSupportedCurrency, "Choose a valid currency."),
  timezone: z.string().trim().refine(isSupportedTimezone, "Choose a valid time zone."),
});
export type StoreProfileInput = z.input<typeof storeProfileSchema>;

/** FR-ONB-02: provision a native store as Draft. It cannot go live until the checklist is complete. */
export async function createNativeStore(db: Db, ctx: TenantContext, input: StoreProfileInput): Promise<Store> {
  authorize(ctx, "store.create");
  const parsed = storeProfileSchema.safeParse(input);
  if (!parsed.success) {
    throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  }
  return db.transaction(async (tx) => {
    // Globally unique public address; on collision retry with a short random suffix (bounded).
    let store: Store | undefined;
    for (let attempt = 0; attempt < 6 && !store; attempt++) {
      const suffix = attempt === 0 ? "" : randomBytes(3).toString("hex");
      [store] = await tx
        .insert(stores)
        .values({
          tenantId: ctx.tenantId,
          name: parsed.data.name,
          mode: "native",
          platform: "native",
          status: "draft",
          country: parsed.data.country,
          currency: parsed.data.currency,
          timezone: parsed.data.timezone,
          slug: slugify(parsed.data.name, suffix),
        })
        .onConflictDoNothing({ target: stores.slug })
        .returning();
    }
    if (!store) throw new DomainError("conflict", "Could not reserve a public address for this store. Please try again.");
    // T1: default theme, sections, categories and content pages, in the same transaction as the store.
    await provisionStoreTemplate(tx as unknown as Db, store);
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId: store.id,
      actorType: "user",
      actorId: ctx.userId,
      action: "store.created",
      targetType: "store",
      targetId: store.id,
      summary: { mode: "native" },
    });
    return store;
  });
}

export async function listStores(db: Db, ctx: TenantContext): Promise<Store[]> {
  authorize(ctx, "store.read");
  return db.select().from(stores).where(eq(stores.tenantId, ctx.tenantId)).orderBy(asc(stores.createdAt));
}

/** Always scoped by tenant: another tenant's store id behaves exactly like a missing one. */
export async function getStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "store.read");
  if (!z.uuid().safeParse(storeId).success) throw new DomainError("not_found", "Store not found.");
  const [store] = await db
    .select()
    .from(stores)
    .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId)))
    .limit(1);
  if (!store) throw new DomainError("not_found", "Store not found.");
  return store;
}

/* ----------------------------------------------------- setup checklist */

export type ChecklistState = "complete" | "not_started" | "unavailable";
export interface ChecklistItem {
  key: string;
  title: string;
  description: string;
  required: boolean;
  state: ChecklistState;
}

/** Facts about the store that the checklist is derived from. Every field comes from persisted state. */
export interface PublishReadiness {
  catalogReady: boolean;
  /** At least one payment method that really works is switched on (cash on delivery today). */
  paymentsReady: boolean;
  /** A merchant explicitly confirmed shipping and tax were reviewed. */
  shippingTaxReviewed: boolean;
  /** Returns, privacy and terms pages are published (template placeholder text cannot be published). */
  policiesReady: boolean;
}

export const POLICY_PAGE_SLUGS = ["returns", "privacy", "terms"] as const;

/**
 * Native-store publish checklist. Steps whose modules are not built yet are
 * reported as "unavailable" — never as complete (UI spec §6.2). The second argument stays a boolean
 * for older callers; the third carries the commerce facts.
 */
export function nativeStoreChecklist(
  store: Store,
  catalogReady = false,
  extra: Partial<Omit<PublishReadiness, "catalogReady">> = {},
): ChecklistItem[] {
  const profileComplete = Boolean(store.name && store.country && store.currency && store.timezone);
  return [
    {
      key: "profile",
      title: "Store profile",
      description: "Name, country, currency and time zone.",
      required: true,
      state: profileComplete ? "complete" : "not_started",
    },
    {
      key: "catalog",
      title: "Add products",
      description: "Create and activate your first product with a price.",
      required: true,
      state: catalogReady ? "complete" : "not_started",
    },
    {
      key: "payments",
      title: "Payments",
      description: "Turn on at least one way for customers to pay. Cash on delivery is available now.",
      required: true,
      state: extra.paymentsReady ? "complete" : "not_started",
    },
    {
      key: "payments_online",
      title: "Online payment provider",
      description: "Card, UPI and wallet payments. No payment provider is connected yet.",
      required: false,
      state: "unavailable",
    },
    {
      key: "shipping_tax",
      title: "Shipping and tax",
      description: "Set your delivery charges (a flat fee, or zones and rates) and your tax (zero is allowed), then confirm you have reviewed them.",
      required: true,
      state: extra.shippingTaxReviewed ? "complete" : "not_started",
    },
    {
      key: "policies",
      title: "Store policies",
      description: "Write and publish your returns, privacy and terms pages.",
      required: true,
      state: extra.policiesReady ? "complete" : "not_started",
    },
  ];
}

/** Reads the persisted facts behind the checklist (tenant + store scoped). */
export async function loadPublishReadiness(db: Db, tenantId: string, storeId: string): Promise<PublishReadiness> {
  const [catalogReady, [settings], [review], pageRows] = await Promise.all([
    hasSellableProduct(db, tenantId, storeId),
    db
      .select({ cod: storeCommerceSettings.codEnabled, online: storeCommerceSettings.onlinePaymentEnabled })
      .from(storeCommerceSettings)
      .where(and(eq(storeCommerceSettings.tenantId, tenantId), eq(storeCommerceSettings.storeId, storeId)))
      .limit(1),
    db
      .select({ at: storeCommerceReviews.shippingTaxReviewedAt })
      .from(storeCommerceReviews)
      .where(and(eq(storeCommerceReviews.tenantId, tenantId), eq(storeCommerceReviews.storeId, storeId)))
      .limit(1),
    db
      .select({ slug: storePages.slug })
      .from(storePages)
      .where(
        and(
          eq(storePages.tenantId, tenantId),
          eq(storePages.storeId, storeId),
          eq(storePages.published, true),
          inArray(storePages.slug, [...POLICY_PAGE_SLUGS]),
        ),
      ),
  ]);
  const published = new Set(pageRows.map((r) => r.slug));
  return {
    catalogReady,
    paymentsReady: Boolean(settings && (settings.cod || (settings.online && onlinePaymentProviderId() !== null))),
    shippingTaxReviewed: Boolean(review),
    policiesReady: POLICY_PAGE_SLUGS.every((s) => published.has(s)),
  };
}

/** True only when the store has at least one ACTIVE product with a price above zero (never faked). */
export async function hasSellableProduct(db: Db, tenantId: string, storeId: string): Promise<boolean> {
  const rows = await db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.tenantId, tenantId),
        eq(products.storeId, storeId),
        eq(products.status, "active"),
        gt(products.basePriceMinor, 0),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export function publishBlockers(
  store: Store,
  catalogReady = false,
  extra: Partial<Omit<PublishReadiness, "catalogReady">> = {},
): ChecklistItem[] {
  if (store.mode !== "native") return [];
  return nativeStoreChecklist(store, catalogReady, extra).filter((i) => i.required && i.state !== "complete");
}

/** FR-ONB-02 AC: "Cannot publish with mandatory setup incomplete." */
export async function publishStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "store.publish");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only native stores can be published.");
  const readiness = await loadPublishReadiness(db, ctx.tenantId, store.id);
  const blockers = publishBlockers(store, readiness.catalogReady, readiness);
  if (blockers.length > 0) {
    throw new DomainError(
      "validation",
      `This store cannot be published yet. Incomplete: ${blockers.map((b) => b.title).join(", ")}.`,
    );
  }
  assertTransition(storeTransitions, store.status, "active", "Store");
  const [updated] = await db
    .update(stores)
    .set({ status: "active", publishedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, store.status)))
    .returning();
  if (!updated) throw new DomainError("conflict", "The store changed while publishing. Refresh and try again.");
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "store.published",
    targetType: "store",
    targetId: storeId,
  });
  return updated;
}

/**
 * Takes a published store offline (active -> paused). Reuses the store status machine: the public storefront
 * already shows "not open yet" (noindex, no sitemap) for every non-active store. Publishing again goes through
 * publishStore, so the checklist rules still apply.
 */
export async function unpublishStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "store.publish");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only native stores can be unpublished.");
  assertTransition(storeTransitions, store.status, "paused", "Store");
  const [updated] = await db
    .update(stores)
    .set({ status: "paused", updatedAt: new Date() })
    .where(and(eq(stores.tenantId, ctx.tenantId), eq(stores.id, storeId), eq(stores.status, store.status)))
    .returning();
  if (!updated) throw new DomainError("conflict", "The store changed while unpublishing. Refresh and try again.");
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action: "store.unpublished",
    targetType: "store",
    targetId: storeId,
  });
  return updated;
}

/** Public lookup for storefront routing: native stores only. The caller decides what a draft store may show publicly. */
export async function getPublicStoreBySlug(db: Db, slug: string): Promise<Store | null> {
  // A suspended or closed merchant's store is not public: it reads exactly like a missing one.
  const [row] = await db
    .select({ store: stores })
    .from(stores)
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(and(eq(stores.slug, slug.toLowerCase()), eq(stores.mode, "native"), eq(tenants.status, "active")))
    .limit(1);
  return row?.store ?? null;
}
