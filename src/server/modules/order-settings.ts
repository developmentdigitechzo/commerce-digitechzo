/**
 * Per-store commerce settings: shipping, tax and the payment methods a store accepts.
 * Defaults are deliberately inert (no fee, no tax, no payment method enabled): nothing is invented.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { storeCommerceSettings, type StoreCommerceSettings } from "@/server/db/schema";
import { onlinePaymentProviderId } from "@/server/payments";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { isIndiaStateCode } from "@/lib/india-states";
import { merchantNativeStore, parse } from "./order-core";
import { MAX_MINOR } from "./order-limits";

/** How long an online order may wait for payment before it is cancelled and its stock released. */
export const PAYMENT_EXPIRY = { defaultMinutes: 30, minMinutes: 5, maxMinutes: 10_080 } as const;

/** Platform default from ORDER_PAYMENT_EXPIRY_MINUTES (clamped); 30 minutes when unset or invalid. A store's own value wins. */
export function platformExpiryMinutes(env: Record<string, string | undefined> = process.env): number {
  const n = Number((env.ORDER_PAYMENT_EXPIRY_MINUTES ?? "").trim());
  if (!Number.isFinite(n) || n <= 0) return PAYMENT_EXPIRY.defaultMinutes;
  return Math.min(Math.max(Math.trunc(n), PAYMENT_EXPIRY.minMinutes), PAYMENT_EXPIRY.maxMinutes);
}
export function effectiveExpiryMinutes(storeValue: number | null | undefined, defaultMinutes = platformExpiryMinutes()): number {
  return storeValue ?? defaultMinutes;
}

const minor = (what: string) =>
  z
    .number({ error: `Enter ${what}.` })
    .int("Use a whole number of minor units.")
    .min(0, "Cannot be negative.")
    .max(MAX_MINOR, "Amount is too large.");

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** Free text shown on invoices: trimmed, no control characters, blank = null. */
const optionalLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters at most.`)
    .refine((v) => !CONTROL.test(v), "Remove special control characters.")
    .transform((v) => (v === "" ? null : v))
    .nullable();

const settingsPatch = z
  .object({
    shippingFlatMinor: minor("a shipping fee"),
    freeShippingOverMinor: minor("a threshold").min(1, "Use null to turn free shipping off.").nullable(),
    taxRateBp: z.number().int("Use whole basis points (1800 = 18%).").min(0).max(10_000, "Tax rate cannot exceed 100%."),
    taxInclusive: z.boolean(),
    codEnabled: z.boolean(),
    onlinePaymentEnabled: z.boolean(),
    unpaidOrderExpiryMinutes: z
      .number({ error: "Enter a number of minutes." })
      .int("Use whole minutes.")
      .min(PAYMENT_EXPIRY.minMinutes, `Use at least ${PAYMENT_EXPIRY.minMinutes} minutes.`)
      .max(PAYMENT_EXPIRY.maxMinutes, "Use 7 days (10080 minutes) at most.")
      .nullable(),
    taxMode: z.enum(["simple", "gst_india"], { error: "Choose how tax is calculated." }),
    originState: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => isIndiaStateCode(v), "Choose a state.")
      .nullable(),
    shippingTaxable: z.boolean(),
    sellerLegalName: optionalLine(160),
    sellerAddress: optionalLine(400),
    sellerTaxId: optionalLine(40),
    sellerTaxIdLabel: optionalLine(30),
    returnWindowDays: z.number({ error: "Enter a number of days." }).int("Use whole days.").min(1, "Use at least 1 day, or leave empty to not offer returns.").max(365, "Use 365 days at most.").nullable(),
    pickupEnabled: z.boolean(),
    pickupInstructions: optionalLine(300),
  })
  .partial();
export type CommerceSettingsPatch = z.input<typeof settingsPatch>;

export type CommerceSettingsView = Pick<
  StoreCommerceSettings,
  "shippingFlatMinor" | "freeShippingOverMinor" | "taxRateBp" | "taxInclusive" | "codEnabled" | "onlinePaymentEnabled"
> & { unpaidOrderExpiryMinutes?: number | null } & Partial<Pick<StoreCommerceSettings, "taxMode" | "originState" | "shippingTaxable" | "pickupEnabled" | "pickupInstructions">>;

/** Used by public pricing when a store never saved settings: same inert defaults as the table. */
export const DEFAULT_COMMERCE_SETTINGS: CommerceSettingsView = {
  shippingFlatMinor: 0,
  freeShippingOverMinor: null,
  taxRateBp: 0,
  taxInclusive: false,
  codEnabled: false,
  onlinePaymentEnabled: false,
  unpaidOrderExpiryMinutes: null,
  taxMode: "simple",
  originState: null,
  shippingTaxable: true,
  pickupEnabled: false,
  pickupInstructions: null,
};

type Exec = Db;

/** Creates the default row if missing (race-safe) and returns it. */
export async function ensureCommerceSettings(db: Exec, tenantId: string, storeId: string): Promise<StoreCommerceSettings> {
  await db.insert(storeCommerceSettings).values({ tenantId, storeId }).onConflictDoNothing();
  const [row] = await db
    .select()
    .from(storeCommerceSettings)
    .where(and(eq(storeCommerceSettings.tenantId, tenantId), eq(storeCommerceSettings.storeId, storeId)))
    .limit(1);
  return row!;
}

/** Read-only variant for public pricing: never writes. */
export async function readCommerceSettings(db: Exec, tenantId: string, storeId: string): Promise<CommerceSettingsView> {
  const [row] = await db
    .select()
    .from(storeCommerceSettings)
    .where(and(eq(storeCommerceSettings.tenantId, tenantId), eq(storeCommerceSettings.storeId, storeId)))
    .limit(1);
  return row ?? DEFAULT_COMMERCE_SETTINGS;
}

export async function getCommerceSettings(db: Db, ctx: TenantContext, storeId: string): Promise<StoreCommerceSettings> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  return ensureCommerceSettings(db, ctx.tenantId, storeId);
}

/** Shipping, tax and payment-method rules change money for every buyer, so they need store.update. */
export async function updateCommerceSettings(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  patch: CommerceSettingsPatch,
): Promise<StoreCommerceSettings> {
  authorize(ctx, "store.update");
  await merchantNativeStore(db, ctx, storeId);
  const data = parse(settingsPatch, patch);
  if (data.onlinePaymentEnabled === true && onlinePaymentProviderId() === null) {
    throw new DomainError("unavailable", "Online payment is not available yet: no payment provider is connected.", {
      onlinePaymentEnabled: "No payment provider is connected.",
    });
  }
  return db.transaction(async (tx) => {
    const before = await ensureCommerceSettings(tx as unknown as Db, ctx.tenantId, storeId);
    const mode = data.taxMode ?? before.taxMode;
    const origin = data.originState !== undefined ? data.originState : before.originState;
    if (mode === "gst_india" && !origin) {
      throw new DomainError("validation", "Please correct the highlighted fields.", { originState: "Choose the state you sell from. It decides CGST + SGST or IGST." });
    }
    const [row] = await tx
      .update(storeCommerceSettings)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(storeCommerceSettings.tenantId, ctx.tenantId), eq(storeCommerceSettings.storeId, storeId)))
      .returning();
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(data) as (keyof typeof data)[]) {
      if (before[k] !== row![k]) changed[k] = { from: before[k], to: row![k] };
    }
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "commerce_settings.updated",
      targetType: "store",
      targetId: storeId,
      summary: { changed },
    });
    return row!;
  });
}
