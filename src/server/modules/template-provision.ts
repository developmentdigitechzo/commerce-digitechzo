/**
 * Low-level configuration-version helpers shared by provisioning (store-template.ts) and the merchant
 * service (store-config.ts). No authorization here: callers must have authorized and tenant-scoped already.
 * Kept free of imports from stores.ts / store-template.ts so there are no import cycles.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { categories, products, storeCapabilities, storeCommerceSettings, storeConfigVersions, type Store, type StoreConfigVersion } from "@/server/db/schema";
import { BASE_TEMPLATE_ID, resolveBuiltIn } from "./template-packs";
import { toSnapshot } from "./template-pack";
import type { LiveState } from "./template-plan";
import type { ConfigDiff, StoreConfigSnapshot } from "./template-types";

type Exec = Db;
type ScopedStore = Pick<Store, "id" | "tenantId">;

export const baseSnapshot = (): StoreConfigSnapshot => toSnapshot(resolveBuiltIn(BASE_TEMPLATE_ID));

export async function latestVersion(db: Exec, tenantId: string, storeId: string): Promise<StoreConfigVersion | null> {
  const [row] = await db
    .select()
    .from(storeConfigVersions)
    .where(and(eq(storeConfigVersions.tenantId, tenantId), eq(storeConfigVersions.storeId, storeId)))
    .orderBy(desc(storeConfigVersions.version))
    .limit(1);
  return row ?? null;
}

export async function loadLiveState(db: Exec, tenantId: string, storeId: string): Promise<LiveState> {
  const caps = await db.select().from(storeCapabilities).where(and(eq(storeCapabilities.tenantId, tenantId), eq(storeCapabilities.storeId, storeId)));
  const cats = await db.select().from(categories).where(and(eq(categories.tenantId, tenantId), eq(categories.storeId, storeId)));
  const counts = await db
    .select({ categoryId: products.categoryId, n: sql<number>`count(*)::int` })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.storeId, storeId)))
    .groupBy(products.categoryId);
  const countBy = new Map(counts.map((c) => [c.categoryId, c.n]));
  const [settings] = await db
    .select()
    .from(storeCommerceSettings)
    .where(and(eq(storeCommerceSettings.tenantId, tenantId), eq(storeCommerceSettings.storeId, storeId)))
    .limit(1);
  // The merchant "edited" the settings if the row changed after the last configuration change (version times
  // and settings writes both use the application clock, so database/app clock skew cannot flip this).
  const latest = await latestVersion(db, tenantId, storeId);
  const baseline = latest?.createdAt ?? settings?.createdAt;
  return {
    capabilities: new Map(caps.map((c) => [c.capabilityKey, { enabled: c.enabled, source: c.source as "template" | "merchant" }])),
    categories: new Map(cats.map((c) => [c.slug, { id: c.id, name: c.name, archived: c.archivedAt !== null, productCount: countBy.get(c.id) ?? 0 }])),
    commerce: {
      taxInclusive: settings?.taxInclusive ?? false,
      merchantEdited: !!settings && !!baseline && settings.updatedAt.getTime() > baseline.getTime(),
    },
  };
}

export async function insertVersion(
  db: Exec,
  store: ScopedStore,
  v: { at?: Date; version: number; source: "provision" | "apply" | "rollback"; mode: ConfigDiff["mode"] | "provision"; snapshot: StoreConfigSnapshot; diff: ConfigDiff; appliedBy: string | null; rolledBackTo?: number },
): Promise<StoreConfigVersion> {
  const [row] = await db
    .insert(storeConfigVersions)
    .values({
      tenantId: store.tenantId,
      storeId: store.id,
      version: v.version,
      templateId: v.snapshot.templateId,
      templateVersion: v.snapshot.templateVersion,
      source: v.source,
      mode: v.mode,
      rolledBackTo: v.rolledBackTo ?? null,
      appliedBy: v.appliedBy,
      snapshot: v.snapshot,
      diff: v.diff,
      // Without `at` the database clock is used (provisioning: same transaction time as the settings row).
      ...(v.at ? { createdAt: v.at } : {}),
    })
    .returning();
  return row!;
}

/**
 * Provisioning hook: records version 1 (Base template) and the default capability rows for a store.
 * Idempotent: does nothing if the store already has a version. Does not change categories or settings
 * (the other hooks already did).
 */
export async function recordInitialConfigVersion(db: Exec, store: ScopedStore, appliedBy: string | null = null): Promise<StoreConfigVersion | null> {
  const existing = await latestVersion(db, store.tenantId, store.id);
  if (existing) return null;
  const snap = baseSnapshot();
  if (snap.capabilities.length) {
    await db
      .insert(storeCapabilities)
      .values(snap.capabilities.map((capabilityKey) => ({ tenantId: store.tenantId, storeId: store.id, capabilityKey, enabled: true, source: "template" })))
      .onConflictDoNothing({ target: [storeCapabilities.storeId, storeCapabilities.capabilityKey] });
  }
  const diff: ConfigDiff = {
    mode: "additive",
    items: [],
    unchanged: 0,
    notes: ["Base store configuration recorded when the store was created."],
  };
  return insertVersion(db, store, { version: 1, source: "provision", mode: "provision", snapshot: snap, diff, appliedBy });
}

/** For other modules: is a capability enabled for this store? Never throws; unknown means false. */
export async function isCapabilityEnabled(db: Exec, tenantId: string, storeId: string, key: string): Promise<boolean> {
  const [row] = await db
    .select({ enabled: storeCapabilities.enabled })
    .from(storeCapabilities)
    .where(and(eq(storeCapabilities.tenantId, tenantId), eq(storeCapabilities.storeId, storeId), eq(storeCapabilities.capabilityKey, key)))
    .limit(1);
  return row?.enabled ?? false;
}
