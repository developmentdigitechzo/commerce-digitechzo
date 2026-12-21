/**
 * Coupons (discount codes) for native stores.
 *
 * Merchant: listDiscounts, getDiscount, createDiscount, updateDiscount, setDiscountEnabled, discountUsage.
 * Pricing: findCouponForCart (read-only checks used by priceCart).
 * Order placement: redeemDiscountInTx (atomic cap), releaseDiscountForOrderInTx (cancel / expiry).
 *
 * A code is stored upper-case and is unique per store, so matching is case-insensitive. The discount is
 * only ever applied inside priceCart on the server. One code per order (unique redemption per order).
 */
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { categories, discountRedemptions, discountTargets, discounts, orders, products, type Discount } from "@/server/db/schema";
import { formatMinor } from "@/lib/money";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { MAX_MINOR, asDb, assertUuid, isUniqueViolation, merchantNativeStore, parse } from "./order-core";
import type { EngineDiscount } from "./pricing-engine";

export const DISCOUNT_LIMITS = { maxPerStore: 500, maxTargets: 100, listPage: 100 } as const;
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;

/** " save10 " -> "SAVE10". Null when it cannot be a code at all. */
export function normalizeCouponCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

const minor = z.number().int("Use a whole number of minor units.").min(0, "Cannot be negative.").max(MAX_MINOR, "Amount is too large.");
const positiveCount = z.number().int("Use a whole number.").min(1, "Use at least 1.").max(1_000_000, "Use a smaller number.");

const discountInput = z
  .object({
    code: z.string().transform((v) => v.trim().toUpperCase()).refine((v) => CODE_RE.test(v), "Use 3 to 32 letters, numbers, - or _ (no spaces)."),
    type: z.enum(["percentage", "fixed"], { error: "Choose percentage or fixed amount." }),
    value: z.number({ error: "Enter the discount." }).int("Use a whole number.").min(1, "Must be above zero.").max(MAX_MINOR, "Amount is too large."),
    minOrderMinor: minor.default(0),
    startsAt: z.date().nullable().default(null),
    endsAt: z.date().nullable().default(null),
    usageLimit: positiveCount.nullable().default(null),
    perCustomerLimit: positiveCount.nullable().default(null),
    appliesTo: z.enum(["all", "products", "categories"]).default("all"),
    targetIds: z.array(z.uuid("Invalid selection.")).max(DISCOUNT_LIMITS.maxTargets, `Choose at most ${DISCOUNT_LIMITS.maxTargets}.`).default([]),
    enabled: z.boolean().default(true),
  })
  .superRefine((d, ctx) => {
    if (d.type === "percentage" && d.value > 10_000) ctx.addIssue({ code: "custom", path: ["value"], message: "A percentage cannot be more than 100." });
    if (d.startsAt && d.endsAt && d.endsAt.getTime() <= d.startsAt.getTime()) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end must be after the start." });
    if (d.appliesTo !== "all" && d.targetIds.length === 0) ctx.addIssue({ code: "custom", path: ["targetIds"], message: "Choose at least one, or apply the code to everything." });
  });
export type DiscountInput = z.input<typeof discountInput>;

export interface DiscountView extends Discount {
  productIds: string[];
  categoryIds: string[];
}

async function targetsOf(db: Db, d: Pick<Discount, "tenantId" | "storeId" | "id">): Promise<{ productIds: string[]; categoryIds: string[] }> {
  const rows = await db
    .select({ productId: discountTargets.productId, categoryId: discountTargets.categoryId })
    .from(discountTargets)
    .where(and(eq(discountTargets.tenantId, d.tenantId), eq(discountTargets.storeId, d.storeId), eq(discountTargets.discountId, d.id)))
    .limit(DISCOUNT_LIMITS.maxTargets);
  return { productIds: rows.flatMap((r) => (r.productId ? [r.productId] : [])), categoryIds: rows.flatMap((r) => (r.categoryId ? [r.categoryId] : [])) };
}

export async function listDiscounts(db: Db, ctx: TenantContext, storeId: string): Promise<Discount[]> {
  authorize(ctx, "discounts.read");
  await merchantNativeStore(db, ctx, storeId);
  return db
    .select()
    .from(discounts)
    .where(and(eq(discounts.tenantId, ctx.tenantId), eq(discounts.storeId, storeId)))
    .orderBy(desc(discounts.createdAt), asc(discounts.code))
    .limit(DISCOUNT_LIMITS.maxPerStore);
}

async function loadDiscount(db: Db, tenantId: string, storeId: string, discountId: string): Promise<Discount> {
  assertUuid(discountId, "Discount");
  const [row] = await db
    .select()
    .from(discounts)
    .where(and(eq(discounts.tenantId, tenantId), eq(discounts.storeId, storeId), eq(discounts.id, discountId)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Discount not found.");
  return row;
}

export async function getDiscount(db: Db, ctx: TenantContext, storeId: string, discountId: string): Promise<DiscountView> {
  authorize(ctx, "discounts.read");
  await merchantNativeStore(db, ctx, storeId);
  const row = await loadDiscount(db, ctx.tenantId, storeId, discountId);
  return { ...row, ...(await targetsOf(db, row)) };
}

/** Targets must be this store's own products / categories; anything else is "not found". */
async function writeTargets(t: Db, scope: { tenantId: string; storeId: string }, discountId: string, appliesTo: string, ids: string[]): Promise<void> {
  await t.delete(discountTargets).where(and(eq(discountTargets.tenantId, scope.tenantId), eq(discountTargets.storeId, scope.storeId), eq(discountTargets.discountId, discountId)));
  if (appliesTo === "all" || ids.length === 0) return;
  const unique = [...new Set(ids)];
  const found =
    appliesTo === "products"
      ? await t.select({ id: products.id }).from(products).where(and(eq(products.tenantId, scope.tenantId), eq(products.storeId, scope.storeId), inArray(products.id, unique)))
      : await t.select({ id: categories.id }).from(categories).where(and(eq(categories.tenantId, scope.tenantId), eq(categories.storeId, scope.storeId), inArray(categories.id, unique)));
  if (found.length !== unique.length) throw new DomainError("validation", "Please correct the highlighted fields.", { targetIds: "One of the selected items no longer exists." });
  await t.insert(discountTargets).values(unique.map((id) => ({ ...scope, discountId, productId: appliesTo === "products" ? id : null, categoryId: appliesTo === "categories" ? id : null })));
}

const auditShape = (d: Discount) => ({ code: d.code, type: d.type, value: d.value, minOrderMinor: d.minOrderMinor, usageLimit: d.usageLimit, perCustomerLimit: d.perCustomerLimit, appliesTo: d.appliesTo, enabled: d.enabled });

export async function createDiscount(db: Db, ctx: TenantContext, storeId: string, input: DiscountInput): Promise<Discount> {
  authorize(ctx, "discounts.manage");
  await merchantNativeStore(db, ctx, storeId);
  const data = parse(discountInput, input);
  const scope = { tenantId: ctx.tenantId, storeId };
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(discounts).where(and(eq(discounts.tenantId, ctx.tenantId), eq(discounts.storeId, storeId)));
  if (n >= DISCOUNT_LIMITS.maxPerStore) throw new DomainError("limit_reached", `A store can have at most ${DISCOUNT_LIMITS.maxPerStore} discount codes.`);
  try {
    return await db.transaction(async (tx) => {
      const t = asDb(tx);
      const { targetIds, ...values } = data;
      const [row] = await t.insert(discounts).values({ ...scope, ...values }).returning();
      await writeTargets(t, scope, row!.id, data.appliesTo, targetIds);
      await recordAudit(t, { ...scope, actorType: "user", actorId: ctx.userId, action: "discount.created", targetType: "discount", targetId: row!.id, summary: auditShape(row!) });
      return row!;
    });
  } catch (e) {
    if (isUniqueViolation(e, "discounts_store_code_key")) throw new DomainError("conflict", "Please correct the highlighted fields.", { code: "This code already exists in this store." });
    throw e;
  }
}

/** The code itself cannot be changed after creation (orders and reports refer to it). */
export async function updateDiscount(db: Db, ctx: TenantContext, storeId: string, discountId: string, input: DiscountInput): Promise<Discount> {
  authorize(ctx, "discounts.manage");
  await merchantNativeStore(db, ctx, storeId);
  const before = await loadDiscount(db, ctx.tenantId, storeId, discountId);
  const data = parse(discountInput, { ...input, code: before.code });
  if (data.usageLimit !== null && data.usageLimit < before.usedCount) {
    throw new DomainError("validation", "Please correct the highlighted fields.", { usageLimit: `${before.usedCount} orders already use this code; the cap cannot be lower.` });
  }
  const scope = { tenantId: ctx.tenantId, storeId };
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const { targetIds, code: _code, ...values } = data;
    void _code;
    const [row] = await t
      .update(discounts)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(discounts.tenantId, ctx.tenantId), eq(discounts.storeId, storeId), eq(discounts.id, discountId), sql`${data.usageLimit}::int is null or ${discounts.usedCount} <= ${data.usageLimit}::int`))
      .returning();
    if (!row) throw new DomainError("conflict", "This discount changed while you were editing it. Refresh and try again.");
    await writeTargets(t, scope, row.id, data.appliesTo, targetIds);
    await recordAudit(t, { ...scope, actorType: "user", actorId: ctx.userId, action: "discount.updated", targetType: "discount", targetId: row.id, summary: { before: auditShape(before), after: auditShape(row) } });
    return row;
  });
}

export async function setDiscountEnabled(db: Db, ctx: TenantContext, storeId: string, discountId: string, enabled: boolean): Promise<Discount> {
  authorize(ctx, "discounts.manage");
  await merchantNativeStore(db, ctx, storeId);
  await loadDiscount(db, ctx.tenantId, storeId, discountId);
  const [row] = await db
    .update(discounts)
    .set({ enabled, updatedAt: new Date() })
    .where(and(eq(discounts.tenantId, ctx.tenantId), eq(discounts.storeId, storeId), eq(discounts.id, discountId)))
    .returning();
  await recordAudit(db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action: enabled ? "discount.enabled" : "discount.disabled", targetType: "discount", targetId: discountId, summary: { code: row!.code } });
  return row!;
}

export interface DiscountUsage {
  discount: DiscountView;
  /** Orders currently holding the code (cancelled and expired orders gave theirs back). */
  activeUses: number;
  releasedUses: number;
  discountGivenMinor: number;
  recent: { orderId: string; orderNumber: number; amountMinor: number; createdAt: Date; released: boolean }[];
}

export async function discountUsage(db: Db, ctx: TenantContext, storeId: string, discountId: string): Promise<DiscountUsage> {
  const discount = await getDiscount(db, ctx, storeId, discountId);
  const where = and(eq(discountRedemptions.tenantId, ctx.tenantId), eq(discountRedemptions.storeId, storeId), eq(discountRedemptions.discountId, discountId));
  const [agg] = await db
    .select({
      active: sql<number>`count(*) filter (where ${discountRedemptions.releasedAt} is null)::int`,
      released: sql<number>`count(*) filter (where ${discountRedemptions.releasedAt} is not null)::int`,
      given: sql<number>`coalesce(sum(${discountRedemptions.amountMinor}) filter (where ${discountRedemptions.releasedAt} is null), 0)::bigint`,
    })
    .from(discountRedemptions)
    .where(where);
  const recent = await db
    .select({ orderId: orders.id, orderNumber: orders.orderNumber, amountMinor: discountRedemptions.amountMinor, createdAt: discountRedemptions.createdAt, releasedAt: discountRedemptions.releasedAt })
    .from(discountRedemptions)
    .innerJoin(orders, and(eq(orders.tenantId, discountRedemptions.tenantId), eq(orders.storeId, discountRedemptions.storeId), eq(orders.id, discountRedemptions.orderId)))
    .where(where)
    .orderBy(desc(discountRedemptions.createdAt))
    .limit(50);
  return {
    discount,
    activeUses: Number(agg?.active ?? 0),
    releasedUses: Number(agg?.released ?? 0),
    discountGivenMinor: Number(agg?.given ?? 0),
    recent: recent.map((r) => ({ orderId: r.orderId, orderNumber: r.orderNumber, amountMinor: r.amountMinor, createdAt: r.createdAt, released: r.releasedAt !== null })),
  };
}

/* ---------------------------------------------------------------- pricing */

export type CouponProblem = "invalid" | "not_started" | "expired" | "used_up" | "min_order" | "not_applicable" | "customer_limit";

/** Pure rule checks (no I/O). Order: enabled, window, total cap, minimum order. */
export function couponRuleProblem(
  d: Pick<Discount, "enabled" | "startsAt" | "endsAt" | "usageLimit" | "usedCount" | "minOrderMinor">,
  at: { now: Date; subtotalMinor: number },
): CouponProblem | null {
  if (!d.enabled) return "invalid";
  if (d.startsAt && at.now.getTime() < d.startsAt.getTime()) return "not_started";
  if (d.endsAt && at.now.getTime() >= d.endsAt.getTime()) return "expired";
  if (d.usageLimit !== null && d.usedCount >= d.usageLimit) return "used_up";
  if (at.subtotalMinor < d.minOrderMinor) return "min_order";
  return null;
}

export function couponProblemMessage(problem: CouponProblem, d: Pick<Discount, "minOrderMinor"> | null, currency: string): string {
  switch (problem) {
    case "invalid":
      return "This code is not valid.";
    case "not_started":
      return "This code is not active yet.";
    case "expired":
      return "This code has expired.";
    case "used_up":
      return "This code has been fully used.";
    case "min_order":
      return `This code needs an order of at least ${formatMinor(d?.minOrderMinor ?? 0, currency)} before delivery and tax.`;
    case "not_applicable":
      return "This code does not apply to the items in your cart.";
    case "customer_limit":
      return "You have already used this code the maximum number of times.";
  }
}

const contactCond = (c: { email?: string | null; phone?: string | null }) => {
  const conds = [c.email ? eq(discountRedemptions.contactEmail, c.email) : undefined, c.phone ? eq(discountRedemptions.contactPhone, c.phone) : undefined].filter(Boolean);
  return conds.length ? or(...conds) : null;
};

async function customerUses(db: Db, d: Discount, contact: { email?: string | null; phone?: string | null }): Promise<number> {
  const cond = contactCond(contact);
  if (!cond) return 0;
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(discountRedemptions)
    .where(and(eq(discountRedemptions.tenantId, d.tenantId), eq(discountRedemptions.storeId, d.storeId), eq(discountRedemptions.discountId, d.id), isNull(discountRedemptions.releasedAt), cond));
  return Number(n);
}

export interface CouponLookup {
  /** Set when the code can be applied right now. */
  discount: (EngineDiscount & { id: string; code: string }) | null;
  problem: CouponProblem | null;
  row: Discount | null;
}

/**
 * Read-only check of a code for a cart. Unknown, malformed and disabled codes are the same "invalid".
 * The per-customer cap is checked only when a contact is known; placement re-checks everything under a lock.
 */
export async function findCouponForCart(
  db: Db,
  scope: { tenantId: string; storeId: string },
  rawCode: string,
  at: { now: Date; subtotalMinor: number; contact?: { email?: string | null; phone?: string | null } | null },
): Promise<CouponLookup> {
  const code = normalizeCouponCode(rawCode);
  if (!code) return { discount: null, problem: "invalid", row: null };
  const [row] = await db
    .select()
    .from(discounts)
    .where(and(eq(discounts.tenantId, scope.tenantId), eq(discounts.storeId, scope.storeId), eq(discounts.code, code)))
    .limit(1);
  if (!row) return { discount: null, problem: "invalid", row: null };
  const problem = couponRuleProblem(row, at);
  if (problem) return { discount: null, problem, row };
  if (row.perCustomerLimit !== null && at.contact && (await customerUses(db, row, at.contact)) >= row.perCustomerLimit) return { discount: null, problem: "customer_limit", row };
  const targets = row.appliesTo === "all" ? { productIds: [], categoryIds: [] } : await targetsOf(db, row);
  return { discount: { id: row.id, code: row.code, type: row.type as "percentage" | "fixed", value: row.value, appliesTo: row.appliesTo as EngineDiscount["appliesTo"], ...targets }, problem: null, row };
}

/* ------------------------------------------------------- order placement */

/**
 * Takes one use of the code for an order, inside the order's transaction. The conditional UPDATE both
 * counts the use and row-locks the discount until commit, so concurrent orders can never go past the cap
 * (the loser's UPDATE sees the winner's count and matches nothing). The per-customer check runs under
 * that same lock. Throws a DomainError when the code can no longer be used; the caller rolls back.
 */
export async function redeemDiscountInTx(
  tx: Db,
  scope: { tenantId: string; storeId: string },
  p: { discountId: string; orderId: string; amountMinor: number; contactEmail: string | null; contactPhone: string | null; now: Date; currency: string },
): Promise<void> {
  const nowIso = p.now.toISOString();
  const [taken] = await tx
    .update(discounts)
    .set({ usedCount: sql`${discounts.usedCount} + 1`, updatedAt: p.now })
    .where(
      and(
        eq(discounts.tenantId, scope.tenantId),
        eq(discounts.storeId, scope.storeId),
        eq(discounts.id, p.discountId),
        eq(discounts.enabled, true),
        sql`(${discounts.usageLimit} is null or ${discounts.usedCount} < ${discounts.usageLimit})`,
        sql`(${discounts.startsAt} is null or ${discounts.startsAt} <= ${nowIso}::timestamptz)`,
        sql`(${discounts.endsAt} is null or ${discounts.endsAt} > ${nowIso}::timestamptz)`,
      ),
    )
    .returning();
  if (!taken) {
    const [row] = await tx.select().from(discounts).where(and(eq(discounts.tenantId, scope.tenantId), eq(discounts.storeId, scope.storeId), eq(discounts.id, p.discountId))).limit(1);
    const problem = (row && couponRuleProblem(row, { now: p.now, subtotalMinor: Number.MAX_SAFE_INTEGER })) ?? "invalid";
    throw new DomainError("conflict", couponProblemMessage(problem, row ?? null, p.currency), { couponCode: couponProblemMessage(problem, row ?? null, p.currency) });
  }
  if (taken.perCustomerLimit !== null) {
    const used = await customerUses(tx, taken, { email: p.contactEmail, phone: p.contactPhone });
    if (used >= taken.perCustomerLimit) {
      const message = couponProblemMessage("customer_limit", taken, p.currency);
      throw new DomainError("conflict", message, { couponCode: message });
    }
  }
  await tx.insert(discountRedemptions).values({ ...scope, discountId: p.discountId, orderId: p.orderId, contactEmail: p.contactEmail, contactPhone: p.contactPhone, amountMinor: p.amountMinor });
}

/**
 * Gives an order's coupon use back (order cancelled or expired). The conditional UPDATE on the redemption
 * is the exactly-once guard: only the call that flips released_at decrements the counter.
 */
export async function releaseDiscountForOrderInTx(tx: Db, scope: { tenantId: string; storeId: string; orderId: string }, now: Date): Promise<boolean> {
  const [released] = await tx
    .update(discountRedemptions)
    .set({ releasedAt: now })
    .where(and(eq(discountRedemptions.tenantId, scope.tenantId), eq(discountRedemptions.storeId, scope.storeId), eq(discountRedemptions.orderId, scope.orderId), isNull(discountRedemptions.releasedAt)))
    .returning({ discountId: discountRedemptions.discountId });
  if (!released) return false;
  await tx
    .update(discounts)
    .set({ usedCount: sql`greatest(${discounts.usedCount} - 1, 0)`, updatedAt: now })
    .where(and(eq(discounts.tenantId, scope.tenantId), eq(discounts.storeId, scope.storeId), eq(discounts.id, released.discountId)));
  return true;
}
