/**
 * Delivery zones and rates for native stores.
 *
 * Nothing is invented: a new store has no zones. With no enabled zone the store uses its single flat fee
 * from checkout settings for every address (the fee the merchant reviewed for the publish checklist).
 * As soon as one zone is enabled, zones decide: only addresses inside a zone can be delivered to.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { shippingRates, shippingZones, type ShippingRate, type ShippingZone } from "@/server/db/schema";
import { isIndiaStateCode } from "@/lib/india-states";
import { isSupportedCountry } from "@/lib/locale-options";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { MAX_MINOR, asDb, assertUuid, merchantNativeStore, parse } from "./order-core";
import { visibleText } from "./validation";

export const SHIPPING_LIMITS = { maxZones: 50, maxRatesPerZone: 20, maxTiers: 10, maxPrefixes: 200 } as const;

const CONTROL = /[\u0000-\u001f\u007f]/;
const minor = z.number({ error: "Enter an amount." }).int("Use a whole number of minor units.").min(0, "Cannot be negative.").max(MAX_MINOR, "Amount is too large.");

const zoneInput = z.object({
  name: visibleText(2, 80, "Enter a zone name."),
  countries: z
    .array(z.string().trim().toUpperCase().refine((c) => /^[A-Z]{2}$/.test(c) && isSupportedCountry(c), "Unknown country."))
    .min(1, "Choose at least one country.")
    .max(60, "Too many countries.")
    .transform((v) => [...new Set(v)]),
  states: z
    .array(z.string().trim().toUpperCase().refine((c) => isIndiaStateCode(c), "Unknown state."))
    .max(40)
    .default([])
    .transform((v) => [...new Set(v)]),
  postalPrefixes: z
    .array(z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,10}$/, "A prefix is 1 to 10 letters or digits."))
    .max(SHIPPING_LIMITS.maxPrefixes, `Use at most ${SHIPPING_LIMITS.maxPrefixes} prefixes.`)
    .default([])
    .transform((v) => [...new Set(v)]),
  enabled: z.boolean().default(true),
}).superRefine((z0, ctx) => {
  if (z0.states.length > 0 && !(z0.countries.length === 1 && z0.countries[0] === "IN")) ctx.addIssue({ code: "custom", path: ["states"], message: "States can only be chosen when the zone is India alone." });
  if (z0.postalPrefixes.length > 0 && z0.countries.length !== 1) ctx.addIssue({ code: "custom", path: ["postalPrefixes"], message: "Postal-code prefixes need a zone with exactly one country." });
});
export type ShippingZoneInput = z.input<typeof zoneInput>;

const rateInput = z
  .object({
    name: visibleText(2, 80, "Enter a name shoppers will see."),
    type: z.enum(["flat", "weight"], { error: "Choose a rate type." }),
    priceMinor: minor.default(0),
    freeOverMinor: minor.min(1, "Enter an amount above zero, or leave empty.").nullable().default(null),
    weightTiers: z
      .array(z.object({ uptoGrams: z.number().int().min(1, "Weight must be above zero.").max(1_000_000, "Weight is too large."), priceMinor: minor }))
      .max(SHIPPING_LIMITS.maxTiers, `Use at most ${SHIPPING_LIMITS.maxTiers} weight tiers.`)
      .default([]),
    codFeeMinor: minor.default(0),
    etaText: z
      .string()
      .trim()
      .max(80, "Use 80 characters at most.")
      .refine((v) => !CONTROL.test(v), "Remove special control characters.")
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
    enabled: z.boolean().default(true),
  })
  .superRefine((r, ctx) => {
    if (r.type === "weight") {
      if (r.weightTiers.length === 0) ctx.addIssue({ code: "custom", path: ["weightTiers"], message: "Add at least one weight tier." });
      const sorted = [...r.weightTiers].sort((a, b) => a.uptoGrams - b.uptoGrams);
      if (sorted.some((t, i) => i > 0 && t.uptoGrams === sorted[i - 1]!.uptoGrams)) ctx.addIssue({ code: "custom", path: ["weightTiers"], message: "Each tier needs a different weight." });
    }
  })
  .transform((r) => (r.type === "weight" ? { ...r, priceMinor: 0, freeOverMinor: null, weightTiers: [...r.weightTiers].sort((a, b) => a.uptoGrams - b.uptoGrams) } : { ...r, weightTiers: [] }));
export type ShippingRateInput = z.input<typeof rateInput>;

export interface ZoneWithRates extends ShippingZone {
  rates: ShippingRate[];
}

/** Used by pricing (no user context): tenant and store come from the resolved store, never the browser. */
export async function readShippingConfig(db: Db, tenantId: string, storeId: string): Promise<ZoneWithRates[]> {
  const zones = await db
    .select()
    .from(shippingZones)
    .where(and(eq(shippingZones.tenantId, tenantId), eq(shippingZones.storeId, storeId)))
    .orderBy(asc(shippingZones.createdAt), asc(shippingZones.id))
    .limit(SHIPPING_LIMITS.maxZones);
  if (zones.length === 0) return [];
  const rates = await db
    .select()
    .from(shippingRates)
    .where(and(eq(shippingRates.tenantId, tenantId), eq(shippingRates.storeId, storeId)))
    .orderBy(asc(shippingRates.createdAt), asc(shippingRates.id))
    .limit(SHIPPING_LIMITS.maxZones * SHIPPING_LIMITS.maxRatesPerZone);
  return zones.map((z0) => ({ ...z0, rates: rates.filter((r) => r.zoneId === z0.id) }));
}

export async function listShippingZones(db: Db, ctx: TenantContext, storeId: string): Promise<ZoneWithRates[]> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  return readShippingConfig(db, ctx.tenantId, storeId);
}

async function loadZone(db: Db, ctx: TenantContext, storeId: string, zoneId: string): Promise<ShippingZone> {
  assertUuid(zoneId, "Delivery zone");
  const [row] = await db.select().from(shippingZones).where(and(eq(shippingZones.tenantId, ctx.tenantId), eq(shippingZones.storeId, storeId), eq(shippingZones.id, zoneId))).limit(1);
  if (!row) throw new DomainError("not_found", "Delivery zone not found.");
  return row;
}

const audit = (db: Db, ctx: TenantContext, storeId: string, action: string, targetType: string, targetId: string, summary: Record<string, unknown>) =>
  recordAudit(db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action, targetType, targetId, summary });

export async function createShippingZone(db: Db, ctx: TenantContext, storeId: string, input: ShippingZoneInput): Promise<ShippingZone> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const data = parse(zoneInput, input);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const [{ n } = { n: 0 }] = await t.select({ n: sql<number>`count(*)::int` }).from(shippingZones).where(and(eq(shippingZones.tenantId, ctx.tenantId), eq(shippingZones.storeId, storeId)));
    if (n >= SHIPPING_LIMITS.maxZones) throw new DomainError("limit_reached", `A store can have at most ${SHIPPING_LIMITS.maxZones} delivery zones.`);
    const [row] = await t.insert(shippingZones).values({ tenantId: ctx.tenantId, storeId, ...data }).returning();
    await audit(t, ctx, storeId, "shipping_zone.created", "shipping_zone", row!.id, { name: row!.name, countries: row!.countries, states: row!.states, postalPrefixes: row!.postalPrefixes.length, enabled: row!.enabled });
    return row!;
  });
}

export async function updateShippingZone(db: Db, ctx: TenantContext, storeId: string, zoneId: string, input: ShippingZoneInput): Promise<ShippingZone> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const before = await loadZone(db, ctx, storeId, zoneId);
  const data = parse(zoneInput, input);
  const [row] = await db
    .update(shippingZones)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(shippingZones.tenantId, ctx.tenantId), eq(shippingZones.storeId, storeId), eq(shippingZones.id, zoneId)))
    .returning();
  await audit(db, ctx, storeId, "shipping_zone.updated", "shipping_zone", zoneId, {
    before: { name: before.name, countries: before.countries, states: before.states, enabled: before.enabled },
    after: { name: row!.name, countries: row!.countries, states: row!.states, enabled: row!.enabled },
  });
  return row!;
}

/** Deleting a zone removes its rates. Past orders keep their own copy of the delivery method. */
export async function deleteShippingZone(db: Db, ctx: TenantContext, storeId: string, zoneId: string): Promise<void> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const before = await loadZone(db, ctx, storeId, zoneId);
  await db.delete(shippingZones).where(and(eq(shippingZones.tenantId, ctx.tenantId), eq(shippingZones.storeId, storeId), eq(shippingZones.id, zoneId)));
  await audit(db, ctx, storeId, "shipping_zone.deleted", "shipping_zone", zoneId, { name: before.name });
}

const rateSummary = (r: ShippingRate) => ({ zoneId: r.zoneId, name: r.name, type: r.type, priceMinor: r.priceMinor, freeOverMinor: r.freeOverMinor, tiers: r.weightTiers.length, codFeeMinor: r.codFeeMinor, enabled: r.enabled });

export async function createShippingRate(db: Db, ctx: TenantContext, storeId: string, zoneId: string, input: ShippingRateInput): Promise<ShippingRate> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  await loadZone(db, ctx, storeId, zoneId);
  const data = parse(rateInput, input);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const [{ n } = { n: 0 }] = await t
      .select({ n: sql<number>`count(*)::int` })
      .from(shippingRates)
      .where(and(eq(shippingRates.tenantId, ctx.tenantId), eq(shippingRates.storeId, storeId), eq(shippingRates.zoneId, zoneId)));
    if (n >= SHIPPING_LIMITS.maxRatesPerZone) throw new DomainError("limit_reached", `A zone can have at most ${SHIPPING_LIMITS.maxRatesPerZone} rates.`);
    const [row] = await t.insert(shippingRates).values({ tenantId: ctx.tenantId, storeId, zoneId, ...data }).returning();
    await audit(t, ctx, storeId, "shipping_rate.created", "shipping_rate", row!.id, rateSummary(row!));
    return row!;
  });
}

async function loadRate(db: Db, ctx: TenantContext, storeId: string, rateId: string): Promise<ShippingRate> {
  assertUuid(rateId, "Delivery rate");
  const [row] = await db.select().from(shippingRates).where(and(eq(shippingRates.tenantId, ctx.tenantId), eq(shippingRates.storeId, storeId), eq(shippingRates.id, rateId))).limit(1);
  if (!row) throw new DomainError("not_found", "Delivery rate not found.");
  return row;
}

export async function updateShippingRate(db: Db, ctx: TenantContext, storeId: string, rateId: string, input: ShippingRateInput): Promise<ShippingRate> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const before = await loadRate(db, ctx, storeId, rateId);
  const data = parse(rateInput, input);
  const [row] = await db
    .update(shippingRates)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(shippingRates.tenantId, ctx.tenantId), eq(shippingRates.storeId, storeId), eq(shippingRates.id, rateId)))
    .returning();
  await audit(db, ctx, storeId, "shipping_rate.updated", "shipping_rate", rateId, { before: rateSummary(before), after: rateSummary(row!) });
  return row!;
}

export async function deleteShippingRate(db: Db, ctx: TenantContext, storeId: string, rateId: string): Promise<void> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const before = await loadRate(db, ctx, storeId, rateId);
  await db.delete(shippingRates).where(and(eq(shippingRates.tenantId, ctx.tenantId), eq(shippingRates.storeId, storeId), eq(shippingRates.id, rateId)));
  await audit(db, ctx, storeId, "shipping_rate.deleted", "shipping_rate", rateId, rateSummary(before));
}
