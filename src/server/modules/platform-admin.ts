/**
 * Platform super-admin read services (v1 is READ-ONLY).
 *
 * PRIVACY RULE: platform staff never see buyer or customer personal data. Every query below selects only counts,
 * sums, names of stores/organizations, enum states and timestamps. Nothing here may select `orders.contact_*`,
 * `orders.shipping_address`, `store_customers`, order lines, `users`, password hashes, API-key hashes, session ids,
 * event payloads or audit summaries. `tests/integration/platform.test.ts` asserts it on real data.
 *
 * Cost: aggregates are GROUP BY queries over a page of tenant ids (never a loop of per-tenant queries).
 */
import { and, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import {
  aiTenantLimits,
  aiUsage,
  auditLogs,
  memberships,
  operations,
  orders,
  platformAdmins,
  platformAuditLogs,
  products,
  stores,
  tenants,
  usageCounters,
} from "@/server/db/schema";
import { platformAuthorize, type PlatformContext } from "@/server/platform/permissions";
import { DomainError } from "./errors";
import { recordPlatformAudit } from "./platform-auth";
import { USAGE_METRICS } from "./usage";

const DAY = 86_400_000;
export const PLATFORM_MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE = 10_000;
const MAX_QUERY = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Rows<T> = T[];
const rowsOf = <T>(res: unknown): Rows<T> => (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as Rows<T>;

/* ---------------------------------------------------------------- overview */

export interface PlatformOverview {
  tenants: number;
  storesByStatus: { status: string; count: number }[];
  orders: { last7Days: number; last30Days: number };
  queue: { available: boolean; depth: number; oldestQueuedAgeSeconds: number | null };
  database: "ok" | "unreachable";
  /** This build runs where host metrics are not available (serverless). Never invented. */
  resources: { cpu: "not_measured"; memory: "not_measured"; disk: "not_measured"; bandwidth: "not_measured" };
  generatedAt: Date;
}

export async function getPlatformOverview(db: Db, admin: PlatformContext, now = new Date()): Promise<PlatformOverview> {
  platformAuthorize(admin, "platform.overview.read");
  let database: PlatformOverview["database"] = "ok";
  try {
    await db.execute(sql`select 1`);
  } catch {
    database = "unreachable";
  }
  if (database === "unreachable") {
    // Say so plainly instead of crashing: nothing else can be read, and nothing is invented.
    return {
      tenants: 0,
      storesByStatus: [],
      orders: { last7Days: 0, last30Days: 0 },
      queue: { available: false, depth: 0, oldestQueuedAgeSeconds: null },
      database,
      resources: { cpu: "not_measured", memory: "not_measured", disk: "not_measured", bandwidth: "not_measured" },
      generatedAt: now,
    };
  }
  const [t] = await db.select({ n: count() }).from(tenants);
  const byStatus = await db.select({ status: stores.status, n: count() }).from(stores).groupBy(stores.status);
  const [o] = await db
    .select({
      d7: sql<number>`count(*) filter (where ${orders.placedAt} >= ${new Date(now.getTime() - 7 * DAY)})::int`,
      d30: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(gte(orders.placedAt, new Date(now.getTime() - 30 * DAY)));

  let queue: PlatformOverview["queue"] = { available: false, depth: 0, oldestQueuedAgeSeconds: null };
  try {
    const [q] = await db
      .select({ depth: count(), oldest: sql<Date | null>`min(${operations.createdAt})` })
      .from(operations)
      .where(eq(operations.status, "queued"));
    const oldest = q?.oldest ? new Date(q.oldest) : null;
    queue = {
      available: true,
      depth: Number(q?.depth ?? 0),
      oldestQueuedAgeSeconds: oldest ? Math.max(0, Math.floor((now.getTime() - oldest.getTime()) / 1000)) : null,
    };
  } catch {
    /* table unavailable: shown as "not available", never as zero */
  }
  return {
    tenants: Number(t?.n ?? 0),
    storesByStatus: byStatus.map((r) => ({ status: r.status, count: Number(r.n) })),
    orders: { last7Days: Number(o?.d7 ?? 0), last30Days: Number(o?.d30 ?? 0) },
    queue,
    database,
    resources: { cpu: "not_measured", memory: "not_measured", disk: "not_measured", bandwidth: "not_measured" },
    generatedAt: now,
  };
}

/* ------------------------------------------------------------------ tenants */

export const TENANT_SORTS = ["created", "name", "orders", "ai"] as const;
export type TenantSort = (typeof TENANT_SORTS)[number];

export interface TenantListInput {
  q?: string;
  sort?: TenantSort;
  page?: number;
  pageSize?: number;
}

export interface TenantListRow {
  id: string;
  name: string;
  createdAt: Date;
  status: string;
  members: number;
  stores: number;
  products: number;
  orders30d: number;
  aiUnits30d: number;
  /** Estimated (reconciled when known) provider cost in micro-units, one entry per currency. Never summed across currencies. */
  aiCost30d: { currency: string; micros: number }[];
}

export interface TenantListResult {
  rows: TenantListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sort: TenantSort;
  q: string;
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export async function listPlatformTenants(db: Db, admin: PlatformContext, input: TenantListInput = {}, now = new Date()): Promise<TenantListResult> {
  platformAuthorize(admin, "platform.tenants.list");
  const sort: TenantSort = (TENANT_SORTS as readonly string[]).includes(input.sort ?? "") ? (input.sort as TenantSort) : "created";
  const pageSize = clampInt(input.pageSize, 1, PLATFORM_MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE);
  const page = clampInt(input.page, 1, MAX_PAGE, 1);
  const q = (input.q ?? "").replace(/\u0000/g, "").toWellFormed().trim().slice(0, MAX_QUERY);
  const since = new Date(now.getTime() - 30 * DAY);
  // `%` and `_` typed by staff are literals, not wildcards (ILIKE's default escape is the backslash).
  const filter = q ? sql`t.name ilike ${`%${q.replace(/[\\%_]/g, "\\$&")}%`}` : sql`true`;

  const total = Number(rowsOf<{ total: number }>(await db.execute(sql`select count(*)::int as total from tenants t where ${filter}`))[0]?.total ?? 0);
  const offset = (page - 1) * pageSize;

  // Step 1: the ids of this page, in the requested order (grouped aggregate joined only when sorting by usage).
  let pageQuery;
  if (sort === "orders") {
    pageQuery = sql`select t.id from tenants t
      left join (select tenant_id, count(*) n from orders where placed_at >= ${since} group by tenant_id) o on o.tenant_id = t.id
      where ${filter} order by coalesce(o.n, 0) desc, t.created_at desc, t.id limit ${pageSize} offset ${offset}`;
  } else if (sort === "ai") {
    pageQuery = sql`select t.id from tenants t
      left join (select tenant_id, sum(input_units + output_units) u from ai_usage where requested_at >= ${since} and status = 'succeeded' group by tenant_id) a on a.tenant_id = t.id
      where ${filter} order by coalesce(a.u, 0) desc, t.created_at desc, t.id limit ${pageSize} offset ${offset}`;
  } else if (sort === "name") {
    pageQuery = sql`select t.id from tenants t where ${filter} order by lower(t.name), t.id limit ${pageSize} offset ${offset}`;
  } else {
    pageQuery = sql`select t.id from tenants t where ${filter} order by t.created_at desc, t.id limit ${pageSize} offset ${offset}`;
  }
  const ids = rowsOf<{ id: string }>(await db.execute(pageQuery)).map((r) => r.id);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (ids.length === 0) return { rows: [], total, page, pageSize, totalPages, sort, q };

  // Step 2: grouped aggregates for exactly those ids.
  const [base, mem, sto, prod, ord, aiUnits, aiCost] = await Promise.all([
    db.select({ id: tenants.id, name: tenants.name, status: tenants.status, createdAt: tenants.createdAt }).from(tenants).where(inArray(tenants.id, ids)),
    db.select({ id: memberships.tenantId, n: count() }).from(memberships).where(and(inArray(memberships.tenantId, ids), eq(memberships.status, "active"))).groupBy(memberships.tenantId),
    db.select({ id: stores.tenantId, n: count() }).from(stores).where(inArray(stores.tenantId, ids)).groupBy(stores.tenantId),
    db.select({ id: products.tenantId, n: count() }).from(products).where(and(inArray(products.tenantId, ids), sql`${products.status} <> 'archived'`)).groupBy(products.tenantId),
    db.select({ id: orders.tenantId, n: count() }).from(orders).where(and(inArray(orders.tenantId, ids), gte(orders.placedAt, since))).groupBy(orders.tenantId),
    db
      .select({ id: aiUsage.tenantId, u: sql<number>`coalesce(sum(${aiUsage.inputUnits} + ${aiUsage.outputUnits}), 0)::float8` })
      .from(aiUsage)
      .where(and(inArray(aiUsage.tenantId, ids), gte(aiUsage.requestedAt, since), eq(aiUsage.status, "succeeded")))
      .groupBy(aiUsage.tenantId),
    db
      .select({
        id: aiUsage.tenantId,
        currency: sql<string>`${aiUsage.currency}`,
        micros: sql<number>`coalesce(sum(coalesce(${aiUsage.costActualMicros}, ${aiUsage.costEstimateMicros})), 0)::float8`,
      })
      .from(aiUsage)
      .where(and(inArray(aiUsage.tenantId, ids), gte(aiUsage.requestedAt, since), eq(aiUsage.status, "succeeded"), isNotNull(aiUsage.currency)))
      .groupBy(aiUsage.tenantId, aiUsage.currency),
  ]);
  const num = (rows: { id: string; n: number | string }[]) => new Map(rows.map((r) => [r.id, Number(r.n)]));
  const mM = num(mem), sM = num(sto), pM = num(prod), oM = num(ord);
  const uM = new Map(aiUnits.map((r) => [r.id, Number(r.u)]));
  const byId = new Map(base.map((b) => [b.id, b]));
  const rows: TenantListRow[] = ids.flatMap((id) => {
    const b = byId.get(id);
    if (!b) return [];
    return [
      {
        id,
        name: b.name,
        createdAt: b.createdAt,
        status: b.status,
        members: mM.get(id) ?? 0,
        stores: sM.get(id) ?? 0,
        products: pM.get(id) ?? 0,
        orders30d: oM.get(id) ?? 0,
        aiUnits30d: uM.get(id) ?? 0,
        aiCost30d: aiCost.filter((c) => c.id === id).map((c) => ({ currency: c.currency, micros: Number(c.micros) })),
      },
    ];
  });
  return { rows, total, page, pageSize, totalPages, sort, q };
}

/* ------------------------------------------------------------ tenant detail */

export interface TenantDetail {
  tenant: { id: string; name: string; status: string; createdAt: Date };
  stores: { id: string; name: string; mode: string; platform: string; status: string; slug: string | null; createdAt: Date }[];
  roles: { role: string; count: number }[];
  counts: { products: number; orders30d: number };
  usage: { metric: string; label: string; unit: string; kind: string; quantity: number }[];
  usageWindowDays: number;
  ai: {
    hasLimitRow: boolean;
    cap: number | null;
    overagePolicy: string | null;
    alertThresholdPct: number | null;
    usedUnits: number;
    usedPct: number | null;
    cost30d: { currency: string; micros: number }[];
  };
  /** Names and times only. Audit payloads are never read. */
  recentActions: { action: string; at: Date }[];
}

export async function getPlatformTenantDetail(db: Db, admin: PlatformContext, tenantId: string, now = new Date()): Promise<TenantDetail> {
  platformAuthorize(admin, "platform.tenant.read");
  if (typeof tenantId !== "string" || !UUID_RE.test(tenantId)) throw new DomainError("not_found", "Organization not found.");
  const [tenant] = await db.select({ id: tenants.id, name: tenants.name, status: tenants.status, createdAt: tenants.createdAt }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) throw new DomainError("not_found", "Organization not found.");

  const since = new Date(now.getTime() - 30 * DAY);
  const sinceDay = since.toISOString().slice(0, 10);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const [storeRows, roles, prod, ord, usage, limits, monthUnits, cost, actions] = await Promise.all([
    db
      .select({ id: stores.id, name: stores.name, mode: stores.mode, platform: stores.platform, status: stores.status, slug: stores.slug, createdAt: stores.createdAt })
      .from(stores)
      .where(eq(stores.tenantId, tenantId))
      .orderBy(stores.createdAt)
      .limit(100),
    db.select({ role: memberships.role, n: count() }).from(memberships).where(and(eq(memberships.tenantId, tenantId), eq(memberships.status, "active"))).groupBy(memberships.role),
    db.select({ n: count() }).from(products).where(and(eq(products.tenantId, tenantId), sql`${products.status} <> 'archived'`)),
    db.select({ n: count() }).from(orders).where(and(eq(orders.tenantId, tenantId), gte(orders.placedAt, since))),
    db
      .select({ metric: usageCounters.metric, q: sql<number>`sum(${usageCounters.quantity})::float8` })
      .from(usageCounters)
      .where(and(eq(usageCounters.tenantId, tenantId), sql`(${usageCounters.period} = 'current' or ${usageCounters.period} >= ${sinceDay})`))
      .groupBy(usageCounters.metric),
    db.select().from(aiTenantLimits).where(eq(aiTenantLimits.tenantId, tenantId)).limit(1),
    db
      .select({ u: sql<number>`coalesce(sum(${aiUsage.inputUnits} + ${aiUsage.outputUnits}), 0)::float8` })
      .from(aiUsage)
      .where(and(eq(aiUsage.tenantId, tenantId), gte(aiUsage.requestedAt, monthStart), sql`${aiUsage.requestedAt} < ${monthEnd}`)),
    db
      .select({
        currency: sql<string>`${aiUsage.currency}`,
        micros: sql<number>`coalesce(sum(coalesce(${aiUsage.costActualMicros}, ${aiUsage.costEstimateMicros})), 0)::float8`,
      })
      .from(aiUsage)
      .where(and(eq(aiUsage.tenantId, tenantId), gte(aiUsage.requestedAt, since), eq(aiUsage.status, "succeeded"), isNotNull(aiUsage.currency)))
      .groupBy(aiUsage.currency),
    db.select({ action: auditLogs.action, at: auditLogs.createdAt }).from(auditLogs).where(eq(auditLogs.tenantId, tenantId)).orderBy(desc(auditLogs.createdAt)).limit(20),
  ]);

  const limit = limits[0];
  const cap = limit?.monthlyUnitCap ?? null;
  const used = Number(monthUnits[0]?.u ?? 0);
  const defs = USAGE_METRICS as Record<string, { label: string; unit: string; kind: string }>;

  // The read is audited only once it succeeded and the data is about to be shown.
  await recordPlatformAudit(db, { adminId: admin.adminId, action: "platform.tenant.viewed", targetTenantId: tenantId });

  return {
    tenant,
    stores: storeRows,
    roles: roles.map((r) => ({ role: r.role, count: Number(r.n) })),
    counts: { products: Number(prod[0]?.n ?? 0), orders30d: Number(ord[0]?.n ?? 0) },
    usage: usage
      .map((u) => ({
        metric: u.metric,
        label: defs[u.metric]?.label ?? u.metric,
        unit: defs[u.metric]?.unit ?? "",
        kind: defs[u.metric]?.kind ?? "unknown",
        quantity: Number(u.q),
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    usageWindowDays: 30,
    ai: {
      hasLimitRow: Boolean(limit),
      cap,
      overagePolicy: limit?.overagePolicy ?? null,
      alertThresholdPct: limit?.alertThresholdPct ?? null,
      usedUnits: used,
      usedPct: cap !== null && cap > 0 ? Math.round((used / cap) * 100) : null,
      cost30d: cost.map((c) => ({ currency: c.currency, micros: Number(c.micros) })),
    },
    recentActions: actions,
  };
}

/* ----------------------------------------------------------------- activity */

export async function listPlatformActivity(db: Db, admin: PlatformContext, limit = 20): Promise<{ action: string; at: Date; by: string | null }[]> {
  platformAuthorize(admin, "platform.audit.read");
  return db
    .select({ action: platformAuditLogs.action, at: platformAuditLogs.createdAt, by: platformAdmins.email })
    .from(platformAuditLogs)
    .leftJoin(platformAdmins, eq(platformAdmins.id, platformAuditLogs.adminId))
    .orderBy(desc(platformAuditLogs.createdAt), desc(platformAuditLogs.id))
    .limit(clampInt(limit, 1, 20, 20));
}
