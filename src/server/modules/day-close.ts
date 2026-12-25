/**
 * Day closing. For one store and one store-local date: sales by how the money came in (counter cash / card /
 * UPI as recorded by staff; online paid; pay on delivery), discounts, tax, refunds; the cashier enters the
 * counted cash and the variance against expected cash is stored.
 *
 * Rules: one close per store per date; a closed day is immutable (no bill or void may change it); reopening is
 * owner-only, needs a reason and is audited with the numbers that were closed; the next close of a reopened
 * day gets revision + 1. Expected cash = counter cash sales of the day - cash refunds recorded that day.
 */
import { and, desc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { counterSales, dayClosings, orders, refunds, type DayClosing, type DayCloseSummary, type SaleBucket } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { dayWindowOf, localDateOf, lockBusinessDay } from "./counter";
import { DomainError } from "./errors";
import { MAX_MINOR, asDb, isUniqueViolation, merchantNativeStore, parse } from "./order-core";

const CONTROL = /[\u0000-\u001f\u007f]/;
const note = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(300).refine((v) => !CONTROL.test(v), "Remove special characters.").optional());
const dateSchema = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date as YYYY-MM-DD.");
const empty = (): SaleBucket => ({ count: 0, totalMinor: 0 });

/** Summarises one store-local day from saved orders and refunds. Read-only. */
export async function computeDaySummary(db: Db, scope: { tenantId: string; storeId: string }, timeZone: string | null | undefined, currency: string, date: string): Promise<DayCloseSummary> {
  const { from, to } = dayWindowOf(date, timeZone);
  const rows = await db
    .select({
      source: orders.source,
      tender: counterSales.tender,
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      n: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${orders.totalMinor}), 0)::bigint`,
      discount: sql<number>`coalesce(sum(${orders.discountMinor}), 0)::bigint`,
      tax: sql<number>`coalesce(sum(${orders.taxMinor}), 0)::bigint`,
    })
    .from(orders)
    .leftJoin(counterSales, and(eq(counterSales.tenantId, orders.tenantId), eq(counterSales.storeId, orders.storeId), eq(counterSales.orderId, orders.id)))
    .where(and(eq(orders.tenantId, scope.tenantId), eq(orders.storeId, scope.storeId), gte(orders.placedAt, from), lt(orders.placedAt, to)))
    .groupBy(orders.source, counterSales.tender, orders.status, orders.paymentStatus);
  const s: DayCloseSummary = {
    currency,
    counter: { cash: empty(), card: empty(), upi: empty() },
    online: { paid: empty(), payOnDelivery: empty() },
    salesMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    refundsMinor: 0,
    refundCount: 0,
    cashRefundsMinor: 0,
    voidedCounterBills: 0,
  };
  const add = (b: SaleBucket, r: (typeof rows)[number]) => {
    b.count += Number(r.n);
    b.totalMinor += Number(r.total);
    s.salesMinor += Number(r.total);
    s.discountMinor += Number(r.discount);
    s.taxMinor += Number(r.tax);
  };
  for (const r of rows) {
    if (r.source === "counter") {
      // Every counter bill counts as a sale, voided ones too: the void shows up as a refund.
      if (r.tender === "cash" || r.tender === "card" || r.tender === "upi") add(s.counter[r.tender], r);
      continue;
    }
    if (r.status === "cancelled") continue;
    if (r.paymentStatus === "paid" || r.paymentStatus === "refunded") add(s.online.paid, r);
    else if (r.paymentStatus === "pay_on_delivery") add(s.online.payOnDelivery, r);
  }
  const [ref] = await db
    .select({ n: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(${refunds.amountMinor}), 0)::bigint` })
    .from(refunds)
    .where(and(eq(refunds.tenantId, scope.tenantId), eq(refunds.storeId, scope.storeId), gte(refunds.createdAt, from), lt(refunds.createdAt, to)));
  s.refundCount = Number(ref?.n ?? 0);
  s.refundsMinor = Number(ref?.total ?? 0);
  const [cashRef] = await db
    .select({ total: sql<number>`coalesce(sum(${refunds.amountMinor}), 0)::bigint` })
    .from(refunds)
    .innerJoin(counterSales, and(eq(counterSales.tenantId, refunds.tenantId), eq(counterSales.storeId, refunds.storeId), eq(counterSales.orderId, refunds.orderId)))
    .where(and(eq(refunds.tenantId, scope.tenantId), eq(refunds.storeId, scope.storeId), gte(refunds.createdAt, from), lt(refunds.createdAt, to), eq(counterSales.tender, "cash")));
  s.cashRefundsMinor = Number(cashRef?.total ?? 0);
  const [voided] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(counterSales)
    .where(and(eq(counterSales.tenantId, scope.tenantId), eq(counterSales.storeId, scope.storeId), gte(counterSales.voidedAt, from), lt(counterSales.voidedAt, to), isNotNull(counterSales.voidedAt)));
  s.voidedCounterBills = Number(voided?.n ?? 0);
  return s;
}

export const expectedCash = (s: DayCloseSummary) => s.counter.cash.totalMinor - s.cashRefundsMinor;

export interface DayStatus {
  date: string;
  timeZone: string;
  today: string;
  /** The stored numbers when closed, otherwise the live ones. */
  summary: DayCloseSummary;
  expectedCashMinor: number;
  closing: DayClosing | null;
}

export async function getDayStatus(db: Db, ctx: TenantContext, storeId: string, dateInput?: string, now = new Date()): Promise<DayStatus> {
  authorize(ctx, "orders.read");
  const store = await merchantNativeStore(db, ctx, storeId);
  const tz = store.timezone ?? "UTC";
  const today = localDateOf(now, tz);
  const date = dateInput ? parse(dateSchema, dateInput) : today;
  const [closing] = await db.select().from(dayClosings).where(and(eq(dayClosings.tenantId, ctx.tenantId), eq(dayClosings.storeId, storeId), eq(dayClosings.businessDate, date))).limit(1);
  const summary = closing?.status === "closed" ? closing.summary : await computeDaySummary(db, { tenantId: ctx.tenantId, storeId }, tz, store.currency ?? "INR", date);
  return { date, timeZone: tz, today, summary, expectedCashMinor: closing?.status === "closed" ? closing.expectedCashMinor : expectedCash(summary), closing: closing ?? null };
}

const closeInput = z.object({ date: dateSchema, countedCashMinor: z.number({ error: "Enter the counted cash." }).int("Use a whole number of minor units.").min(0, "Cash cannot be negative.").max(MAX_MINOR), note });
export type CloseDayInput = z.input<typeof closeInput>;

export async function closeDay(db: Db, ctx: TenantContext, storeId: string, input: CloseDayInput, now = new Date()): Promise<DayClosing> {
  authorize(ctx, "day.close");
  const store = await merchantNativeStore(db, ctx, storeId);
  const data = parse(closeInput, input);
  const tz = store.timezone ?? "UTC";
  if (data.date > localDateOf(now, tz)) throw new DomainError("validation", "A day that has not happened yet cannot be closed.", { date: "Choose today or an earlier date." });
  try {
    return await db.transaction(async (tx) => {
      const t = asDb(tx);
      await lockBusinessDay(t, ctx.tenantId, storeId, data.date, true);
      const [existing] = await t.select().from(dayClosings).where(and(eq(dayClosings.tenantId, ctx.tenantId), eq(dayClosings.storeId, storeId), eq(dayClosings.businessDate, data.date))).for("update").limit(1);
      if (existing?.status === "closed") throw new DomainError("conflict", `${data.date} is already closed. Closed days cannot be changed; the owner can reopen it.`);
      const summary = await computeDaySummary(t, { tenantId: ctx.tenantId, storeId }, tz, store.currency ?? "INR", data.date);
      const expected = expectedCash(summary);
      const values = { summary, expectedCashMinor: expected, countedCashMinor: data.countedCashMinor, varianceMinor: data.countedCashMinor - expected, note: data.note ?? null, closedByUserId: ctx.userId, closedAt: now, updatedAt: now };
      let row: DayClosing;
      if (existing) {
        [row] = (await t.update(dayClosings).set({ ...values, status: "closed", revision: existing.revision + 1 }).where(and(eq(dayClosings.id, existing.id), eq(dayClosings.status, "reopened"))).returning()) as [DayClosing];
        if (!row) throw new DomainError("conflict", "This day changed while you were closing it. Refresh and try again.");
      } else {
        [row] = (await t.insert(dayClosings).values({ tenantId: ctx.tenantId, storeId, businessDate: data.date, status: "closed", revision: 1, ...values }).returning()) as [DayClosing];
      }
      await recordAudit(t, {
        tenantId: ctx.tenantId,
        storeId,
        actorType: "user",
        actorId: ctx.userId,
        action: "day.closed",
        targetType: "day_closing",
        targetId: row.id,
        summary: { date: data.date, revision: row.revision, salesMinor: summary.salesMinor, refundsMinor: summary.refundsMinor, expectedCashMinor: expected, countedCashMinor: data.countedCashMinor, varianceMinor: row.varianceMinor },
      });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e, "day_closings_store_date_key")) throw new DomainError("conflict", `${data.date} is already closed.`);
    throw e;
  }
}

/** Owner only. Reopens a closed day so it can be closed again with corrected numbers. Audited with what was closed. */
export async function reopenDay(db: Db, ctx: TenantContext, storeId: string, dateInput: string, reasonInput: string, now = new Date()): Promise<DayClosing> {
  if (ctx.role !== "owner") throw new DomainError("forbidden", "Only the workspace owner can reopen a closed day.");
  await merchantNativeStore(db, ctx, storeId);
  const date = parse(dateSchema, dateInput);
  const reason = parse(z.string().trim().min(3, "Enter a short reason.").max(300).refine((v) => !CONTROL.test(v), "Remove special characters."), reasonInput);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const [row] = await t
      .update(dayClosings)
      .set({ status: "reopened", reopenedByUserId: ctx.userId, reopenedAt: now, reopenReason: reason, updatedAt: now })
      .where(and(eq(dayClosings.tenantId, ctx.tenantId), eq(dayClosings.storeId, storeId), eq(dayClosings.businessDate, date), eq(dayClosings.status, "closed")))
      .returning();
    if (!row) {
      const [cur] = await t.select().from(dayClosings).where(and(eq(dayClosings.tenantId, ctx.tenantId), eq(dayClosings.storeId, storeId), eq(dayClosings.businessDate, date))).limit(1);
      if (!cur) throw new DomainError("not_found", "That day has not been closed.");
      return cur; // already reopened: nothing changes
    }
    await recordAudit(t, {
      tenantId: ctx.tenantId,
      storeId,
      actorType: "user",
      actorId: ctx.userId,
      action: "day.reopened",
      targetType: "day_closing",
      targetId: row.id,
      isSensitive: true,
      summary: { date, reason, revision: row.revision, closedSalesMinor: row.summary.salesMinor, closedExpectedCashMinor: row.expectedCashMinor, closedCountedCashMinor: row.countedCashMinor, closedVarianceMinor: row.varianceMinor },
    });
    return row;
  });
}

export async function listDayClosings(db: Db, ctx: TenantContext, storeId: string, limit = 14): Promise<DayClosing[]> {
  authorize(ctx, "orders.read");
  await merchantNativeStore(db, ctx, storeId);
  return db
    .select()
    .from(dayClosings)
    .where(and(eq(dayClosings.tenantId, ctx.tenantId), eq(dayClosings.storeId, storeId)))
    .orderBy(desc(dayClosings.businessDate))
    .limit(Math.min(Math.max(limit, 1), 60));
}
