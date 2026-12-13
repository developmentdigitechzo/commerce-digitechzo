import { and, asc, eq, gt } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { products, stores, tenants, type Store } from "@/server/db/schema";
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

/**
 * Native-store publish checklist. Steps whose modules are not built yet are
 * reported as "unavailable" — never as complete (UI spec §6.2).
 */
export function nativeStoreChecklist(store: Store, catalogReady = false): ChecklistItem[] {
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
      description: "Connect a payment provider so customers can pay.",
      required: true,
      state: "unavailable",
    },
    {
      key: "shipping_tax",
      title: "Shipping and tax",
      description: "Define where you ship and how tax is applied.",
      required: true,
      state: "unavailable",
    },
    {
      key: "policies",
      title: "Store policies",
      description: "Returns, refunds, privacy and terms pages.",
      required: true,
      state: "unavailable",
    },
  ];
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

export function publishBlockers(store: Store, catalogReady = false): ChecklistItem[] {
  if (store.mode !== "native") return [];
  return nativeStoreChecklist(store, catalogReady).filter((i) => i.required && i.state !== "complete");
}

/** FR-ONB-02 AC: "Cannot publish with mandatory setup incomplete." */
export async function publishStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  authorize(ctx, "store.publish");
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "Only native stores can be published.");
  const blockers = publishBlockers(store, await hasSellableProduct(db, ctx.tenantId, store.id));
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
