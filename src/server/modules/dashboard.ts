/**
 * Merchant dashboard read models (BL-ANL-01). Read-only, real data only.
 *
 * - Every query filters by ctx.tenantId AND the store id; another tenant's store looks like a missing one.
 * - Orders are read in ONE grouped query per window (day x currency), bounded to at most 90 local days;
 *   today / 7 / 30 day totals are derived from those same buckets so the numbers can never disagree.
 * - Money stays in integer minor units, grouped by currency, and is never added across currencies.
 * - Day boundaries follow the store's time zone (see src/lib/dashboard-range.ts).
 * - `analytics.operational` shows counts, stock and setup; amounts, order value and best sellers need
 *   `analytics.read`. Without it those fields are `null` (not zero).
 * Definitions: "Orders" excludes cancelled orders. "Order value" is the total of those orders (includes
 * shipping and tax). "Paid" is the part whose payment status is Paid (cash collected or verified payment).
 */
import { and, count, desc, eq, gte, inArray, lt, max, ne, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { events, orderItems, orders, variants, products, inventoryLevels } from "@/server/db/schema";
import type { OrderStatus, PaymentStatus, Store } from "@/server/db/schema";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { getStore, listStores, loadPublishReadiness, nativeStoreChecklist, type ChecklistItem } from "./stores";
import { getStoreIntegration, listActiveKeys } from "./integrations";
import { LOW_STOCK_THRESHOLD } from "@/lib/catalogue-status";
import {
  type Bucket,
  type CurrencyTotals,
  type RangeDays,
  addDays,
  dailyOrderCounts,
  dayWindow,
  totalsByCurrency,
  type DayWindow,
} from "@/lib/dashboard-range";

export const MAX_RECENT_ORDERS = 8;
export const MAX_TOP_PRODUCTS = 5;
export const MAX_STOCK_ROWS = 10;
export const MAX_EVENT_TYPES = 12;
export const MAX_OVERVIEW_STORES = 25;

export interface PeriodTotals {
  orders: number;
  /** Null when the role may not see amounts. */
  byCurrency: CurrencyTotals[] | null;
}

export interface OrderBuckets {
  window: DayWindow;
  buckets: Bucket[];
  today: PeriodTotals;
  d7: PeriodTotals;
  d30: PeriodTotals;
  range: PeriodTotals;
  daily: { day: string; orders: number }[];
}

function period(buckets: Bucket[], from: string, to: string, financial: boolean): PeriodTotals {
  const all = totalsByCurrency(buckets, from, to);
  return {
    orders: all.reduce((s, c) => s + c.orders, 0),
    byCurrency: financial ? all : null,
  };
}

/** One grouped query: orders per (local day, currency) for the last max(30, range) days. Bounded: <= 90 days. */
export async function loadOrderBuckets(
  db: Db,
  tenantId: string,
  store: Pick<Store, "id" | "timezone">,
  range: RangeDays,
  now: Date,
  financial: boolean,
): Promise<OrderBuckets> {
  const fetchDays = Math.max(30, range);
  const window = dayWindow(now, store.timezone, fetchDays);
  const dayExpr = sql<string>`to_char(${orders.placedAt} at time zone ${window.timeZone}, 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      day: dayExpr,
      currency: orders.currency,
      orders: count(),
      value: sql<string>`coalesce(sum(${orders.totalMinor}), 0)`,
      paid: sql<string>`coalesce(sum(${orders.totalMinor}) filter (where ${orders.paymentStatus} = 'paid'), 0)`,
    })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenantId),
        eq(orders.storeId, store.id),
        ne(orders.status, "cancelled"),
        gte(orders.placedAt, window.startUtc),
        lt(orders.placedAt, window.endUtc),
      ),
    )
    // Ordinals: the zone is a bind parameter, so repeating the expression would not match the select list.
    .groupBy(sql`1`, sql`2`)
    .limit(fetchDays * 8);
  const buckets: Bucket[] = rows.map((r) => ({
    day: r.day,
    currency: r.currency,
    orders: Number(r.orders),
    valueMinor: Number(r.value),
    paidMinor: Number(r.paid),
  }));
  const today = window.today;
  const rangeDays = window.days.slice(-range);
  return {
    window,
    buckets,
    today: period(buckets, today, today, financial),
    d7: period(buckets, addDays(today, -6), today, financial),
    d30: period(buckets, addDays(today, -29), today, financial),
    range: period(buckets, rangeDays[0]!, today, financial),
    daily: dailyOrderCounts(buckets, rangeDays),
  };
}

export interface StockItem {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  title: string;
  onHand: number;
  level: "out" | "low";
}
export interface TopProduct {
  productId: string;
  name: string;
  units: number;
}
export interface RecentOrder {
  id: string;
  orderNumber: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  currency: string;
  /** Null when the role may not see amounts. */
  totalMinor: number | null;
  contactName: string;
  placedAt: Date;
}
export interface OpenPayments {
  payOnDelivery: number;
  awaitingPayment: number;
  /** Amounts still to be collected per currency; null without analytics.read. */
  outstandingByCurrency: { currency: string; minor: number }[] | null;
}
export interface EventHealth {
  lastEventAt: Date | null;
  windowDays: number;
  totalInWindow: number;
  byType: { name: string; count: number }[];
  byStatus: { status: string; count: number }[];
  /** More event types exist than are listed. */
  truncated: boolean;
}
export interface ChecklistProgress {
  done: number;
  total: number;
  items: { key: string; title: string; state: "complete" | "not_started" | "unavailable"; required: boolean }[];
}

export interface StoreDashboard {
  store: Store;
  now: Date;
  range: RangeDays;
  financial: boolean;
  /** Orders exist for connected stores only once event processing exists; today they do not. */
  ordersAvailable: boolean;
  hasAnyOrders: boolean;
  orderBuckets: OrderBuckets | null;
  statusCounts: { status: OrderStatus; count: number }[];
  openPayments: OpenPayments | null;
  /** Orders still to be worked on, whatever their date (the range only shapes the charts). */
  openOrders: { placed: number; confirmed: number; packed: number } | null;
  stock: { out: number; low: number; items: StockItem[] } | null;
  topProducts: TopProduct[] | null;
  recentOrders: RecentOrder[];
  eventHealth: EventHealth | null;
  checklist: ChecklistProgress | null;
}

function toProgress(items: ChecklistItem[]): ChecklistProgress {
  return {
    done: items.filter((i) => i.state === "complete").length,
    total: items.length,
    items: items.map((i) => ({ key: i.key, title: i.title, state: i.state, required: i.required })),
  };
}

export async function getStoreDashboard(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { range?: RangeDays; now?: Date } = {},
): Promise<StoreDashboard> {
  authorize(ctx, "analytics.operational");
  const store = await getStore(db, ctx, storeId);
  const range = opts.range ?? 7;
  const now = opts.now ?? new Date();
  const financial = can(ctx.role, "analytics.read");
  const base: StoreDashboard = {
    store, now, range, financial, ordersAvailable: store.mode === "native", hasAnyOrders: false, orderBuckets: null,
    statusCounts: [], openPayments: null, openOrders: null, stock: null, topProducts: null, recentOrders: [], eventHealth: null, checklist: null,
  };
  if (store.mode === "native") return { ...base, ...(await nativeParts(db, ctx, store, range, now, financial)) };
  return { ...base, ...(await connectedParts(db, ctx, store, range, now)) };
}

async function nativeParts(db: Db, ctx: TenantContext, store: Store, range: RangeDays, now: Date, financial: boolean) {
  const tenantId = ctx.tenantId;
  const scope = and(eq(orders.tenantId, tenantId), eq(orders.storeId, store.id));
  const [orderBuckets, anyOrder, readiness] = await Promise.all([
    loadOrderBuckets(db, tenantId, store, range, now, financial),
    db.select({ id: orders.id }).from(orders).where(scope).limit(1),
    loadPublishReadiness(db, tenantId, store.id),
  ]);
  const w = orderBuckets.window;
  const rangeStart = dayWindow(now, store.timezone, range).startUtc;
  const inRange = and(scope, gte(orders.placedAt, rangeStart), lt(orders.placedAt, w.endUtc));

  const [statusRows, workRows, openRows, stockRows, stockCounts, topRows, recentRows] = await Promise.all([
    db.select({ status: orders.status, n: count() }).from(orders).where(inRange).groupBy(orders.status),
    db.select({ status: orders.status, n: count() }).from(orders).where(and(scope, inArray(orders.status, ["placed", "confirmed", "packed"]))).groupBy(orders.status),
    db
      .select({ pay: orders.paymentStatus, currency: orders.currency, n: count(), sum: sql<string>`coalesce(sum(${orders.totalMinor}), 0)` })
      .from(orders)
      .where(and(scope, ne(orders.status, "cancelled"), inArray(orders.paymentStatus, ["pay_on_delivery", "awaiting_payment"])))
      .groupBy(orders.paymentStatus, orders.currency)
      .limit(32),
    db
      .select({
        variantId: variants.id, productId: products.id, productName: products.name, sku: variants.sku, title: variants.title, onHand: inventoryLevels.onHand,
      })
      .from(variants)
      .innerJoin(inventoryLevels, and(eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId), eq(inventoryLevels.variantId, variants.id)))
      .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
      .where(stockScope(tenantId, store.id))
      .orderBy(inventoryLevels.onHand, products.name, variants.sku)
      .limit(MAX_STOCK_ROWS),
    db
      .select({
        out: sql<number>`count(*) filter (where ${inventoryLevels.onHand} <= 0)::int`,
        low: sql<number>`count(*) filter (where ${inventoryLevels.onHand} > 0)::int`,
      })
      .from(variants)
      .innerJoin(inventoryLevels, and(eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId), eq(inventoryLevels.variantId, variants.id)))
      .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
      .where(stockScope(tenantId, store.id)),
    financial
      ? db
          .select({ productId: orderItems.productId, name: max(orderItems.productName), units: sql<string>`sum(${orderItems.quantity})` })
          .from(orderItems)
          .innerJoin(orders, and(eq(orders.tenantId, orderItems.tenantId), eq(orders.storeId, orderItems.storeId), eq(orders.id, orderItems.orderId)))
          .where(and(inRange, ne(orders.status, "cancelled")))
          .groupBy(orderItems.productId)
          .orderBy(desc(sql`sum(${orderItems.quantity})`), orderItems.productId)
          .limit(MAX_TOP_PRODUCTS)
      : Promise.resolve(null),
    db
      .select({
        id: orders.id, orderNumber: orders.orderNumber, status: orders.status, shippingMethod: orders.shippingMethod, source: orders.source, paymentStatus: orders.paymentStatus,
        currency: orders.currency, totalMinor: orders.totalMinor, contactName: orders.contactName, placedAt: orders.placedAt,
      })
      .from(orders)
      .where(scope)
      .orderBy(desc(orders.placedAt), desc(orders.id))
      .limit(MAX_RECENT_ORDERS),
  ]);

  const items: StockItem[] = stockRows.map((r) => ({ ...r, level: r.onHand <= 0 ? "out" : "low" }));
  const openPayments: OpenPayments = {
    payOnDelivery: openRows.filter((r) => r.pay === "pay_on_delivery").reduce((s, r) => s + Number(r.n), 0),
    awaitingPayment: openRows.filter((r) => r.pay === "awaiting_payment").reduce((s, r) => s + Number(r.n), 0),
    outstandingByCurrency: financial ? sumByCurrency(openRows.map((r) => ({ currency: r.currency, minor: Number(r.sum) }))) : null,
  };
  const waiting = (s: OrderStatus) => Number(workRows.find((r) => r.status === s)?.n ?? 0);
  return {
    ordersAvailable: true,
    hasAnyOrders: anyOrder.length > 0,
    orderBuckets,
    statusCounts: statusRows.map((r) => ({ status: r.status, count: Number(r.n) })),
    openPayments,
    openOrders: { placed: waiting("placed"), confirmed: waiting("confirmed"), packed: waiting("packed") },
    stock: { out: Number(stockCounts[0]?.out ?? 0), low: Number(stockCounts[0]?.low ?? 0), items },
    topProducts: topRows ? topRows.map((r) => ({ productId: r.productId, name: r.name ?? "Product", units: Number(r.units) })) : null,
    recentOrders: recentRows.map((r) => ({ ...r, totalMinor: financial ? r.totalMinor : null })),
    checklist: toProgress(nativeStoreChecklist(store, readiness.catalogReady, readiness)),
  };
}

/** Tracked, live variants of active products at or below the shared low-stock threshold. */
function stockScope(tenantId: string, storeId: string) {
  return and(
    eq(variants.tenantId, tenantId),
    eq(variants.storeId, storeId),
    eq(variants.trackStock, true),
    sql`${variants.archivedAt} is null`,
    eq(products.status, "active"),
    sql`${inventoryLevels.onHand} <= ${LOW_STOCK_THRESHOLD}`,
  );
}

function sumByCurrency(rows: { currency: string; minor: number }[]): { currency: string; minor: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.currency, (m.get(r.currency) ?? 0) + r.minor);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, minor]) => ({ currency, minor }));
}

async function connectedParts(db: Db, ctx: TenantContext, store: Store, range: RangeDays, now: Date) {
  const window = dayWindow(now, store.timezone, range);
  const integration = await getStoreIntegration(db, ctx, store.id);
  const keys = await listActiveKeys(db, ctx, store.id);
  const items: ChecklistProgress["items"] = [
    { key: "registered", title: "Website registered", state: "complete", required: true },
    { key: "key", title: "Server key issued", state: keys.length > 0 ? "complete" : "not_started", required: true },
    { key: "first_event", title: "First event received", state: integration?.status === "connected" ? "complete" : "not_started", required: true },
  ];
  let eventHealth: EventHealth | null = null;
  if (can(ctx.role, "events.read")) {
    const scope = and(eq(events.tenantId, ctx.tenantId), eq(events.storeId, store.id));
    const inWindow = and(scope, gte(events.receivedAt, window.startUtc), lt(events.receivedAt, window.endUtc));
    const [[last], byType, byStatus] = await Promise.all([
      db.select({ at: max(events.receivedAt) }).from(events).where(scope),
      db
        .select({ name: events.eventName, n: count() })
        .from(events)
        .where(inWindow)
        .groupBy(events.eventName)
        .orderBy(desc(count()), events.eventName)
        .limit(MAX_EVENT_TYPES + 1),
      db.select({ status: events.processingStatus, n: count() }).from(events).where(inWindow).groupBy(events.processingStatus),
    ]);
    eventHealth = {
      lastEventAt: last?.at ?? null,
      windowDays: range,
      totalInWindow: byStatus.reduce((s, r) => s + Number(r.n), 0),
      byType: byType.slice(0, MAX_EVENT_TYPES).map((r) => ({ name: r.name, count: Number(r.n) })),
      byStatus: byStatus.map((r) => ({ status: r.status, count: Number(r.n) })),
      truncated: byType.length > MAX_EVENT_TYPES,
    };
  }
  return {
    ordersAvailable: false,
    eventHealth,
    checklist: { done: items.filter((i) => i.state === "complete").length, total: items.length, items },
  };
}

/* --------------------------------------------------------------- tenant overview */

export interface StoreSummary {
  store: Store;
  ordersAvailable: boolean;
  today: PeriodTotals | null;
  range: PeriodTotals | null;
  lastEventAt: Date | null;
}
export interface TenantOverview {
  now: Date;
  range: RangeDays;
  financial: boolean;
  totalStores: number;
  stores: StoreSummary[];
  truncated: boolean;
  /** Per-currency totals over the stores shown (each store's own local days). Never summed across currencies. */
  rangeByCurrency: CurrencyTotals[] | null;
  rangeOrders: number;
}

export async function getTenantOverview(
  db: Db,
  ctx: TenantContext,
  opts: { range?: RangeDays; now?: Date } = {},
): Promise<TenantOverview> {
  authorize(ctx, "analytics.operational");
  const range = opts.range ?? 7;
  const now = opts.now ?? new Date();
  const financial = can(ctx.role, "analytics.read");
  const all = await listStores(db, ctx);
  const shown = all.slice(0, MAX_OVERVIEW_STORES);
  const summaries = await Promise.all(
    shown.map(async (store): Promise<StoreSummary> => {
      if (store.mode === "native") {
        const b = await loadOrderBuckets(db, ctx.tenantId, store, range, now, financial);
        return { store, ordersAvailable: true, today: b.today, range: b.range, lastEventAt: null };
      }
      const [row] = await db
        .select({ at: max(events.receivedAt) })
        .from(events)
        .where(and(eq(events.tenantId, ctx.tenantId), eq(events.storeId, store.id)));
      return { store, ordersAvailable: false, today: null, range: null, lastEventAt: row?.at ?? null };
    }),
  );
  const merged = new Map<string, CurrencyTotals>();
  let rangeOrders = 0;
  for (const s of summaries) {
    rangeOrders += s.range?.orders ?? 0;
    for (const c of s.range?.byCurrency ?? []) {
      const cur = merged.get(c.currency) ?? { currency: c.currency, orders: 0, valueMinor: 0, paidMinor: 0, averageOrderMinor: null };
      cur.orders += c.orders;
      cur.valueMinor += c.valueMinor;
      cur.paidMinor += c.paidMinor;
      merged.set(c.currency, cur);
    }
  }
  const rangeByCurrency = financial
    ? [...merged.values()]
        .sort((a, b) => a.currency.localeCompare(b.currency))
        .map((c) => ({ ...c, averageOrderMinor: c.orders > 0 ? Math.round(c.valueMinor / c.orders) : null }))
    : null;
  return { now, range, financial, totalStores: all.length, stores: summaries, truncated: all.length > shown.length, rangeByCurrency, rangeOrders };
}

