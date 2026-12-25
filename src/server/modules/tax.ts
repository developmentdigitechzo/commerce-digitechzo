/**
 * Regional tax rates for native stores (the per-store mode, default rate and seller details live in
 * checkout settings, order-settings.ts).
 *
 * The merchant enters every rate. DigiTechzo calculates with them and gives no tax advice.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { taxRates, type TaxRate } from "@/server/db/schema";
import { isSupportedCountry } from "@/lib/locale-options";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { assertUuid, isUniqueViolation, merchantNativeStore, parse } from "./order-core";
import { visibleText } from "./validation";

export const TAX_LIMITS = { maxRates: 200 } as const;

const taxRateInput = z.object({
  country: z.string().trim().toUpperCase().refine((c) => /^[A-Z]{2}$/.test(c) && isSupportedCountry(c), "Choose a country."),
  region: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{0,10}$/, "Use a short region code (letters and digits), or leave empty for the whole country.").default(""),
  label: visibleText(2, 20, "Enter a label such as VAT or Sales tax."),
  rateBp: z.number({ error: "Enter a rate." }).int("Use up to two decimals.").min(0, "Cannot be negative.").max(10_000, "A rate cannot exceed 100%."),
});
export type TaxRateInput = z.input<typeof taxRateInput>;

export async function readTaxRates(db: Db, tenantId: string, storeId: string): Promise<TaxRate[]> {
  return db
    .select()
    .from(taxRates)
    .where(and(eq(taxRates.tenantId, tenantId), eq(taxRates.storeId, storeId)))
    .orderBy(asc(taxRates.country), asc(taxRates.region))
    .limit(TAX_LIMITS.maxRates);
}

export async function listTaxRates(db: Db, ctx: TenantContext, storeId: string): Promise<TaxRate[]> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  return readTaxRates(db, ctx.tenantId, storeId);
}

/** Creates the rate for (country, region), or replaces it if one exists. */
export async function saveTaxRate(db: Db, ctx: TenantContext, storeId: string, input: TaxRateInput): Promise<TaxRate> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  const data = parse(taxRateInput, input);
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(taxRates).where(and(eq(taxRates.tenantId, ctx.tenantId), eq(taxRates.storeId, storeId)));
  const [existing] = await db
    .select({ id: taxRates.id })
    .from(taxRates)
    .where(and(eq(taxRates.tenantId, ctx.tenantId), eq(taxRates.storeId, storeId), eq(taxRates.country, data.country), eq(taxRates.region, data.region ?? "")))
    .limit(1);
  // Replacing an existing rate never adds a row, so it is allowed even at the cap.
  if (!existing && n >= TAX_LIMITS.maxRates) throw new DomainError("limit_reached", `A store can have at most ${TAX_LIMITS.maxRates} regional tax rates.`);
  try {
    const [row] = await db
      .insert(taxRates)
      .values({ tenantId: ctx.tenantId, storeId, ...data })
      .onConflictDoUpdate({ target: [taxRates.storeId, taxRates.country, taxRates.region], set: { label: data.label, rateBp: data.rateBp, updatedAt: new Date() } })
      .returning();
    await recordAudit(db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action: "tax_rate.saved", targetType: "tax_rate", targetId: row!.id, summary: { country: row!.country, region: row!.region, label: row!.label, rateBp: row!.rateBp } });
    return row!;
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "A rate for this region already exists. Refresh and try again.");
    throw e;
  }
}

export async function deleteTaxRate(db: Db, ctx: TenantContext, storeId: string, rateId: string): Promise<void> {
  authorize(ctx, "commerce.manage");
  await merchantNativeStore(db, ctx, storeId);
  assertUuid(rateId, "Tax rate");
  const [row] = await db.delete(taxRates).where(and(eq(taxRates.tenantId, ctx.tenantId), eq(taxRates.storeId, storeId), eq(taxRates.id, rateId))).returning();
  if (!row) throw new DomainError("not_found", "Tax rate not found.");
  await recordAudit(db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action: "tax_rate.deleted", targetType: "tax_rate", targetId: rateId, summary: { country: row.country, region: row.region, rateBp: row.rateBp } });
}

/** Most specific merchant rate for a destination: country + region, then the whole country. Pure. */
export function matchTaxRate(rates: readonly TaxRate[], country: string, region: string | null | undefined): TaxRate | null {
  const c = country.toUpperCase();
  const r = (region ?? "").toUpperCase();
  return (r ? rates.find((x) => x.country === c && x.region === r) : undefined) ?? rates.find((x) => x.country === c && x.region === "") ?? null;
}
