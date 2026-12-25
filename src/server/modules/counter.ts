/**
 * Counter billing (point of sale) for native stores, on the SAME order and stock model as the online store.
 *
 * A bill is a normal order (source "counter", payment method "counter") priced by `priceCart` exactly like an
 * online order for the same cart (the "pickup" delivery method: no delivery charge, taxed as a sale at the
 * store). Stock is taken with the same atomic `applyStockDelta` ("sold"), the order number and the gap-free
 * invoice number come from the same per-store counters, and the bill is idempotent per bill key.
 *
 * Payment: staff RECORD what they received (cash, card swiped on their own machine, UPI shown on their own
 * phone). Nothing here talks to a payment provider, so the receipt never says a provider processed anything.
 */
import { createHash } from "node:crypto";
import { and, asc, desc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  counterSales,
  dayClosings,
  inventoryLevels,
  orderItems,
  orderTaxLines,
  orders,
  orderReturns,
  payments,
  products,
  storeCommerceSettings,
  variants,
  COUNTER_TENDERS,
  type CounterSale,
  type Order,
  type OrderItem,
  type ShippingAddress,
} from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { applyStockDelta } from "./catalogue";
import { redeemDiscountInTx } from "./discounts";
import { DomainError } from "./errors";
import { MAX_LINE_QUANTITY, MAX_LINES, MAX_MINOR, appendOrderEvent, asDb, assertUuid, auditOrder, cancelOrderInTx, escapeLike, isUniqueViolation, merchantNativeStore, parse } from "./order-core";
import { cartLinesSchema, mergeCartLines, normalizeQuotePhone, priceCart, CartNotOrderableError, PICKUP_OPTION_ID, type Quote, type StoreForOrders } from "./order-quote";
import { recordRefundInTx } from "./order-refunds";
import { ensureCommerceSettings } from "./order-settings";
import { issueInvoiceInTx, upsertCustomer } from "./orders";
import { startOfDayInZone } from "./store-insights";
import { formatMinor } from "@/lib/money";

export const COUNTER_LIMITS = { searchResults: 20, historyPage: 50 } as const;
const WALK_IN_PHONE = "walk-in";
const WALK_IN_NAME = "Walk-in customer";
const CONTROL = /[\u0000-\u001f\u007f]/;
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Store-local calendar date (YYYY-MM-DD) of an instant. Bad zones fall back to UTC. */
export function localDateOf(at: Date, timeZone: string | null | undefined): string {
  let tz = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    tz = "UTC";
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** The [from, to) instants of a store-local date. */
export function dayWindowOf(date: string, timeZone: string | null | undefined): { from: Date; to: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new DomainError("validation", "Enter a date as YYYY-MM-DD.", { date: "Enter a valid date." });
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  if (new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) !== date) throw new DomainError("validation", "That date does not exist.", { date: "Enter a valid date." });
  const startFor = (yy: number, mm: number, dd: number) => {
    // Noon UTC of the date is inside the same local date for zones within +-11h; probe the neighbours for the rest.
    for (const shiftH of [12, 0, 24]) {
      const probe = new Date(Date.UTC(yy, mm - 1, dd, shiftH));
      const start = startOfDayInZone(probe, timeZone);
      if (localDateOf(start, timeZone) === `${String(yy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`) return start;
    }
    return startOfDayInZone(new Date(Date.UTC(yy, mm - 1, dd, 12)), timeZone);
  };
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return { from: startFor(y, m, d), to: startFor(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()) };
}

/** A closed day is immutable: no new bill or void may change the numbers that were closed. */
export async function lockBusinessDay(db: Db, tenantId: string, storeId: string, date: string, exclusive: boolean): Promise<void> {
  const key = sql`hashtext(${`${tenantId}:${storeId}:${date}`})`;
  await db.execute(exclusive ? sql`select pg_advisory_xact_lock(${key})` : sql`select pg_advisory_xact_lock_shared(${key})`);
}

async function assertDayOpen(db: Db, tenantId: string, storeId: string, date: string): Promise<void> {
  // Shared lock: bills run side by side, but a day close (exclusive) waits for them and they wait for it.
  await lockBusinessDay(db, tenantId, storeId, date, false);
  const [c] = await db.select({ status: dayClosings.status }).from(dayClosings).where(and(eq(dayClosings.tenantId, tenantId), eq(dayClosings.storeId, storeId), eq(dayClosings.businessDate, date))).limit(1);
  if (c?.status === "closed") throw new DomainError("conflict", `The day ${date} is already closed. The owner can reopen it if a correction is needed.`);
}

async function counterStore(db: Db, ctx: TenantContext, storeId: string): Promise<StoreForOrders> {
  const store = await merchantNativeStore(db, ctx, storeId);
  if (!store.currency) throw new DomainError("unavailable", "Set the store currency before billing at the counter.");
  if (store.status === "archived") throw new DomainError("unavailable", "This store is archived.");
  return { id: store.id, tenantId: store.tenantId, currency: store.currency, country: store.country, name: store.name, slug: store.slug, timezone: store.timezone };
}

/* --------------------------------------------------------------- search */

export interface CounterItem {
  variantId: string;
  sku: string;
  label: string;
  unitPriceMinor: number;
  trackStock: boolean;
  onHand: number | null;
  allowNegative: boolean;
}

/** Typed SKU or name search for the bill screen. Active products, non-archived variants, bounded. */
export async function searchCounterItems(db: Db, ctx: TenantContext, storeId: string, query: string): Promise<CounterItem[]> {
  authorize(ctx, "counter.bill");
  await counterStore(db, ctx, storeId);
  const term = z.string().trim().max(80).parse(query ?? "");
  const like = `%${escapeLike(term)}%`;
  const rows = await db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      productName: products.name,
      title: variants.title,
      base: products.basePriceMinor,
      override: variants.priceOverrideMinor,
      trackStock: variants.trackStock,
      onHand: inventoryLevels.onHand,
      allowNegative: inventoryLevels.allowNegative,
    })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .leftJoin(inventoryLevels, and(eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId), eq(inventoryLevels.variantId, variants.id)))
    .where(
      and(
        eq(variants.tenantId, ctx.tenantId),
        eq(variants.storeId, storeId),
        isNull(variants.archivedAt),
        eq(products.status, "active"),
        term ? or(ilike(variants.sku, like), ilike(products.name, like), ilike(variants.title, like)) : undefined,
      ),
    )
    // An exact SKU match first (what a scanner or a typed SKU should land on), then by name.
    .orderBy(sql`case when upper(${variants.sku}) = upper(${term}) then 0 else 1 end`, asc(products.name), asc(variants.title))
    .limit(COUNTER_LIMITS.searchResults);
  return rows.map((r) => ({
    variantId: r.variantId,
    sku: r.sku,
    label: `${r.productName}${r.title && r.title.toLowerCase() !== "default" ? ` (${r.title})` : ""}`,
    unitPriceMinor: r.override ?? r.base,
    trackStock: r.trackStock,
    onHand: r.trackStock ? (r.onHand ?? 0) : null,
    allowNegative: r.allowNegative ?? false,
  }));
}

/* ----------------------------------------------------------------- quote */

const billLinesSchema = cartLinesSchema;

/** Prices a bill (read only) with the same engine and rules as the online store. Used for the live total. */
export async function quoteCounterBill(db: Db, ctx: TenantContext, storeId: string, input: { lines: z.input<typeof billLinesSchema>; couponCode?: string | null }): Promise<Quote> {
  authorize(ctx, "counter.bill");
  const store = await counterStore(db, ctx, storeId);
  const lines = mergeCartLines(parse(billLinesSchema, input.lines));
  const settings = await ensureCommerceSettings(db, store.tenantId, store.id);
  return priceCart(db, store, { ...settings, pickupEnabled: true }, lines, { couponCode: input.couponCode ?? null, shippingOptionId: PICKUP_OPTION_ID, now: new Date() });
}

/* ------------------------------------------------------------------ sale */

const billInput = z.object({
  billKey: z
    .string()
    .trim()
    .min(8, "Bill key must be 8 to 100 characters.")
    .max(100, "Bill key must be 8 to 100 characters.")
    .regex(/^[A-Za-z0-9._:-]+$/, "Use letters, numbers and . _ : - only."),
  lines: billLinesSchema,
  couponCode: z.preprocess(blank, z.string().trim().max(64).optional()),
  customerName: z.preprocess(blank, z.string().trim().min(2, "Enter at least 2 letters.").max(100).refine((v) => !CONTROL.test(v), "Remove special characters.").optional()),
  customerPhone: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s().-]/g, ""))
      .refine((v) => /^\+?[0-9]{7,15}$/.test(v), "Enter a valid phone number (7 to 15 digits).")
      .optional(),
  ),
  tender: z.enum(COUNTER_TENDERS, { error: "Choose how the customer paid." }),
  /** Cash handed over, in minor units. Omitted = exact amount. Ignored for card and UPI. */
  tenderedMinor: z.number().int().min(0).max(MAX_MINOR).optional(),
  /** The total the cashier saw. A different server total refuses the bill. */
  expectedTotalMinor: z.number().int().min(0).max(MAX_MINOR).optional(),
});
export type CounterBillInput = z.input<typeof billInput>;

export interface CounterSaleResult {
  order: Order;
  items: OrderItem[];
  sale: CounterSale;
  replayed: boolean;
}

async function loadResult(db: Db, sale: CounterSale, replayed: boolean): Promise<CounterSaleResult> {
  const [order] = await db.select().from(orders).where(and(eq(orders.tenantId, sale.tenantId), eq(orders.storeId, sale.storeId), eq(orders.id, sale.orderId))).limit(1);
  const items = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, sale.tenantId), eq(orderItems.storeId, sale.storeId), eq(orderItems.orderId, sale.orderId)))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));
  return { order: order!, items, sale, replayed };
}

async function findByBillKey(db: Db, storeId: string, billKey: string, requestHash: string): Promise<CounterSaleResult | null> {
  const [sale] = await db.select().from(counterSales).where(and(eq(counterSales.storeId, storeId), eq(counterSales.billKey, billKey))).limit(1);
  if (!sale) return null;
  const [o] = await db.select({ requestHash: orders.requestHash }).from(orders).where(and(eq(orders.storeId, storeId), eq(orders.id, sale.orderId))).limit(1);
  if (!o || o.requestHash !== requestHash) throw new DomainError("conflict", "This bill key was already used for a different bill. Start a new bill.");
  return loadResult(db, sale, true);
}

/**
 * Completes a counter bill. Idempotent per (store, billKey): a retry returns the first bill and changes nothing.
 * Re-prices inside the transaction, takes stock atomically (never below zero unless the variant allows it),
 * issues the next gap-free invoice number and records the payment as received by staff, all or nothing.
 */
export async function createCounterSale(db: Db, ctx: TenantContext, storeId: string, input: CounterBillInput): Promise<CounterSaleResult> {
  authorize(ctx, "counter.bill");
  const store0 = await counterStore(db, ctx, storeId);
  const data = parse(billInput, input);
  const lines = mergeCartLines(data.lines);
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ l: [...lines].sort((a, b) => (a.variantId < b.variantId ? -1 : 1)), c: [data.customerName ?? null, data.customerPhone ?? null], t: data.tender, ...(data.couponCode ? { k: data.couponCode.toUpperCase() } : {}) }))
    .digest("hex");
  const replay = await findByBillKey(db, storeId, data.billKey, requestHash);
  if (replay) return replay;

  try {
    return await db.transaction(async (tx) => {
      const t = asDb(tx);
      const now = new Date();
      const store = await counterStore(t, ctx, storeId);
      const scope = { tenantId: store.tenantId, storeId: store.id };
      await assertDayOpen(t, store.tenantId, store.id, localDateOf(now, store0.timezone));
      const settings = await ensureCommerceSettings(t, store.tenantId, store.id);
      const priceSettings = { ...settings, pickupEnabled: true };
      const quoteOpts = { couponCode: data.couponCode, shippingOptionId: PICKUP_OPTION_ID, paymentMethod: null, contact: { phone: data.customerPhone ?? null }, now };
      const quote = await priceCart(t, store, priceSettings, lines, quoteOpts);
      if (!quote.orderable) throw new CartNotOrderableError(quote);
      if (data.couponCode && !quote.coupon) {
        const message = quote.couponError ?? "This code is not valid.";
        throw new DomainError("validation", message, { couponCode: message });
      }
      if (data.expectedTotalMinor !== undefined && data.expectedTotalMinor !== quote.totalMinor) {
        throw new CartNotOrderableError(quote, "The total changed since you last saw it. Check the new total and try again.");
      }
      const total = quote.totalMinor;
      const tendered = data.tender === "cash" ? (data.tenderedMinor ?? total) : total;
      if (tendered < total) {
        const message = `Cash received is less than the total ${formatMinor(total, quote.currency)}.`;
        throw new DomainError("validation", message, { tenderedMinor: message });
      }
      const change = tendered - total;

      // Stock first, fixed variant order: the single conditional UPDATE per line stops two sellers taking the last unit.
      for (const l of [...quote.lines].sort((a, b) => (a.variantId < b.variantId ? -1 : 1))) {
        if (!l.trackStock) continue;
        try {
          await applyStockDelta(t, { ...scope, variantId: l.variantId, delta: -l.quantity, reason: "sold", note: "Counter sale", actorType: "user", actorId: ctx.userId });
        } catch (e) {
          if (e instanceof DomainError && e.code === "conflict") throw new CartNotOrderableError(await priceCart(t, store, priceSettings, lines, quoteOpts));
          throw e;
        }
      }

      const customer = await upsertCustomer(
        t,
        scope,
        { name: data.customerName ?? (data.customerPhone ? "Customer" : WALK_IN_NAME), phone: data.customerPhone ?? WALK_IN_PHONE, marketingConsent: false },
        now,
      );
      const [counter] = await t
        .update(storeCommerceSettings)
        .set({ nextOrderNumber: sql`${storeCommerceSettings.nextOrderNumber} + 1` })
        .where(and(eq(storeCommerceSettings.tenantId, store.tenantId), eq(storeCommerceSettings.storeId, store.id)))
        .returning({ next: storeCommerceSettings.nextOrderNumber });
      const orderNumber = counter!.next - 1;
      const invoice = await issueInvoiceInTx(t, scope, now);
      const address: ShippingAddress = { line1: "Sold at the store counter", city: "In store", postalCode: "-", country: store.country ?? "IN" };
      const [order] = await t
        .insert(orders)
        .values({
          ...scope,
          orderNumber,
          status: "delivered",
          paymentStatus: "paid",
          paymentMethod: "counter",
          currency: quote.currency,
          subtotalMinor: quote.subtotalMinor,
          shippingMinor: 0,
          taxMinor: quote.taxMinor,
          totalMinor: total,
          taxRateBp: quote.taxRateBp,
          taxInclusive: quote.taxInclusive,
          discountMinor: quote.discountMinor,
          discountCode: quote.coupon?.code ?? null,
          codFeeMinor: 0,
          shippingMethod: { id: PICKUP_OPTION_ID, kind: "pickup", name: "Sold at the counter", etaText: null },
          source: "counter",
          createdByUserId: ctx.userId,
          customerId: customer.id,
          contactName: data.customerName ?? (data.customerPhone ? "Customer" : WALK_IN_NAME),
          contactEmail: null,
          contactPhone: data.customerPhone ?? WALK_IN_PHONE,
          shippingAddress: address,
          idempotencyKey: `counter:${data.billKey}`,
          requestHash,
          accessTokenHash: null,
          invoiceNumber: invoice.invoiceNumber,
          invoicedAt: invoice.invoicedAt,
          invoiceSeller: invoice.invoiceSeller,
          placedAt: now,
          confirmedAt: now,
          packedAt: now,
          shippedAt: now,
          deliveredAt: now,
        })
        .returning();
      const items = await t
        .insert(orderItems)
        .values(
          quote.lines.map((l) => ({
            ...scope,
            orderId: order!.id,
            productId: l.productId!,
            variantId: l.variantId,
            productName: l.productName!,
            variantSku: l.variantSku!,
            variantTitle: l.variantTitle!,
            optionValues: l.optionValues,
            unitPriceMinor: l.unitPriceMinor!,
            quantity: l.quantity,
            lineTotalMinor: l.lineTotalMinor!,
            stockDecremented: l.trackStock,
            discountMinor: l.discountMinor,
            taxMinor: l.taxMinor,
            taxRateBp: l.taxRateBp,
            hsnCode: l.hsnCode,
          })),
        )
        .returning();
      if (quote.taxComponents.length > 0) {
        const itemByVariant = new Map(items.map((i) => [i.variantId, i.id]));
        await t.insert(orderTaxLines).values(
          quote.taxComponents.map((c) => ({ ...scope, orderId: order!.id, orderItemId: c.variantId ? itemByVariant.get(c.variantId)! : null, label: c.label, ratePpm: c.ratePpm, baseMinor: c.baseMinor, amountMinor: c.amountMinor })),
        );
      }
      if (quote.coupon && quote.couponId) {
        await redeemDiscountInTx(t, scope, { discountId: quote.couponId, orderId: order!.id, amountMinor: quote.discountMinor, contactEmail: null, contactPhone: data.customerPhone ?? null, now, currency: quote.currency });
      }
      await t.insert(payments).values({
        ...scope,
        orderId: order!.id,
        provider: "counter",
        method: "counter",
        status: "paid",
        amountMinor: total,
        currency: quote.currency,
        providerReference: null,
        idempotencyKey: `order:${order!.id}`,
        confirmedAt: now,
      });
      const [sale] = await t
        .insert(counterSales)
        .values({
          ...scope,
          orderId: order!.id,
          billKey: data.billKey,
          tender: data.tender,
          tenderedMinor: tendered,
          changeMinor: change,
          businessDate: localDateOf(now, store0.timezone),
          soldByUserId: ctx.userId,
        })
        .returning();
      const actor = { type: "user", id: ctx.userId } as const;
      const oscope = { ...scope, orderId: order!.id };
      await appendOrderEvent(t, oscope, { type: "placed", toStatus: "delivered", paymentTo: "paid", actor, note: `Billed at the counter. ${data.tender === "cash" ? "Cash" : data.tender === "card" ? "Card" : "UPI"} recorded as received by staff.` });
      await appendOrderEvent(t, oscope, { type: "invoice_issued", actor: { type: "system" }, note: `Invoice ${invoice.invoiceNumber} issued.` });
      await auditOrder(t, scope, actor, "counter.sale_created", order!.id, {
        orderNumber,
        invoiceNumber: invoice.invoiceNumber,
        totalMinor: total,
        currency: quote.currency,
        tender: data.tender,
        lines: quote.lines.length,
        discountMinor: quote.discountMinor,
      });
      return { order: order!, items, sale: sale!, replayed: false };
    });
  } catch (e) {
    const winner = await findByBillKey(db, storeId, data.billKey, requestHash);
    if (winner) return winner;
    if (isUniqueViolation(e, "orders_store_idempotency_key") || isUniqueViolation(e, "counter_sales_bill_key")) throw new DomainError("conflict", "This bill is still being saved. Please check the bill list before trying again.");
    throw e;
  }
}

/* ------------------------------------------------------------------ void */

const voidReason = z.string().trim().min(3, "Enter a short reason.").max(300).refine((v) => !CONTROL.test(v), "Remove special characters.");

/**
 * Voids a counter bill: the order is cancelled through the shared cancel path (stock returns to the shelf
 * exactly once, coupon use is released) and the full refund is RECORDED (the cashier hands the money back; no
 * money moves through DigiTechzo). The invoice number stays on the record. Owner, admin and manager only
 * (needs orders.refund). Repeating the call changes nothing.
 */
export async function voidCounterSale(db: Db, ctx: TenantContext, storeId: string, orderId: string, reasonInput: string): Promise<CounterSaleResult> {
  authorize(ctx, "orders.refund");
  await merchantNativeStore(db, ctx, storeId);
  assertUuid(orderId, "Bill");
  const reason = parse(voidReason, reasonInput);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const [order] = await t
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, orderId), eq(orders.source, "counter")))
      .for("update")
      .limit(1);
    if (!order) throw new DomainError("not_found", "Bill not found.");
    const [sale] = await t.select().from(counterSales).where(and(eq(counterSales.tenantId, ctx.tenantId), eq(counterSales.storeId, storeId), eq(counterSales.orderId, order.id))).limit(1);
    if (!sale) throw new DomainError("not_found", "Bill not found.");
    if (sale.voidedAt) return loadResult(t, sale, true);
    // A return that was already filed restocks on its own; voiding as well would put the same items on the shelf twice.
    const [filed] = await t.select({ id: orderReturns.id }).from(orderReturns).where(and(eq(orderReturns.tenantId, ctx.tenantId), eq(orderReturns.storeId, storeId), eq(orderReturns.orderId, order.id), ne(orderReturns.status, "rejected"))).limit(1);
    if (filed) throw new DomainError("conflict", "A return was already recorded for this bill, so it cannot be voided. Finish or reject the return first.");
    // The refund is booked today, so today must still be open.
    await assertDayOpen(t, ctx.tenantId, storeId, localDateOf(now, (await merchantNativeStore(t, ctx, storeId)).timezone));
    const scope = { tenantId: ctx.tenantId, storeId, orderId: order.id };
    const actor = { type: "user", id: ctx.userId } as const;
    const cancelled = await cancelOrderInTx(t, scope, actor, `Voided at the counter: ${reason}`, now, { includeDelivered: true });
    if (!cancelled) throw new DomainError("conflict", "This bill can no longer be voided.");
    const remaining = cancelled.totalMinor - cancelled.refundedMinor;
    if (remaining > 0 && cancelled.paymentStatus === "paid") {
      await recordRefundInTx(t, scope, actor, { amountMinor: remaining, idempotencyKey: `void:${order.id}`, note: `Voided: ${reason}`, now });
    }
    const [updated] = await t
      .update(counterSales)
      .set({ voidedAt: now, voidedByUserId: ctx.userId, voidReason: reason })
      .where(and(eq(counterSales.tenantId, ctx.tenantId), eq(counterSales.storeId, storeId), eq(counterSales.id, sale.id), isNull(counterSales.voidedAt)))
      .returning();
    await auditOrder(t, scope, actor, "counter.sale_voided", order.id, { orderNumber: order.orderNumber, invoiceNumber: order.invoiceNumber, refundedMinor: remaining });
    return loadResult(t, updated ?? sale, false);
  });
}

/* ---------------------------------------------------------------- reading */

export interface CounterBillRow {
  orderId: string;
  orderNumber: number;
  invoiceNumber: number | null;
  placedAt: Date;
  totalMinor: number;
  currency: string;
  tender: string;
  voided: boolean;
  itemCount: number;
}

/** Recent counter bills, newest first. `date` (store-local YYYY-MM-DD) limits to one day. */
export async function listCounterSales(db: Db, ctx: TenantContext, storeId: string, opts: { date?: string; limit?: number } = {}): Promise<CounterBillRow[]> {
  authorize(ctx, "counter.bill");
  await counterStore(db, ctx, storeId);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), COUNTER_LIMITS.historyPage);
  const rows = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      invoiceNumber: orders.invoiceNumber,
      placedAt: orders.placedAt,
      totalMinor: orders.totalMinor,
      currency: orders.currency,
      tender: counterSales.tender,
      voidedAt: counterSales.voidedAt,
      itemCount: sql<number>`(select coalesce(sum(${orderItems.quantity}), 0)::int from ${orderItems} where ${orderItems.tenantId} = ${orders.tenantId} and ${orderItems.storeId} = ${orders.storeId} and ${orderItems.orderId} = ${orders.id})`,
    })
    .from(counterSales)
    .innerJoin(orders, and(eq(orders.tenantId, counterSales.tenantId), eq(orders.storeId, counterSales.storeId), eq(orders.id, counterSales.orderId)))
    .where(and(eq(counterSales.tenantId, ctx.tenantId), eq(counterSales.storeId, storeId), opts.date ? eq(counterSales.businessDate, opts.date) : undefined))
    .orderBy(desc(orders.placedAt), desc(orders.orderNumber))
    .limit(limit);
  return rows.map((r) => ({ ...r, voided: r.voidedAt !== null, itemCount: Number(r.itemCount) }));
}

export async function getCounterSaleForOrder(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<CounterSale | null> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  assertUuid(orderId, "Order");
  const [sale] = await db.select().from(counterSales).where(and(eq(counterSales.tenantId, ctx.tenantId), eq(counterSales.storeId, storeId), eq(counterSales.orderId, orderId))).limit(1);
  return sale ?? null;
}
