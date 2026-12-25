/**
 * Merchant Activity log (read-only view of `audit_logs`).
 *
 * - `audit.read` (owner, admin) is checked first. Every query filters by `ctx.tenantId`; a store, actor or cursor from
 *   another workspace simply matches nothing.
 * - 50 rows per page, newest first, keyset ("cursor") pagination on (created_at, id). The cursor is opaque to callers
 *   and carries the full-precision timestamp as text so rows created in the same millisecond are never skipped.
 * - Rows are turned into plain sentences by `src/lib/audit-summary.ts`, which reads only allow-listed summary keys.
 *   The raw summary JSON, trace ids and target ids never leave this module.
 */
import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { auditLogs, memberships, stores, users } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { describeAudit } from "@/lib/audit-summary";
import { DomainError } from "./errors";

export const AUDIT_PAGE_SIZE = 50;

export interface AuditFilters {
  storeId?: string | null;
  /** A user id, or "system" / "api_key". */
  actor?: string | null;
  /** Lower-case letters, digits, dots and underscores, e.g. "order." or "product.created". */
  actionPrefix?: string | null;
  /** UTC calendar days, inclusive. */
  from?: string | null;
  to?: string | null;
}

export interface AuditRow {
  id: string;
  at: Date;
  storeName: string | null;
  actorLabel: string;
  action: string;
  text: string;
  known: boolean;
}

export interface AuditPage {
  rows: AuditRow[];
  nextCursor: string | null;
  filters: { storeId: string | null; actor: string | null; actionPrefix: string; from: string | null; to: string | null };
  /** Choices for the filter controls (this workspace only). */
  stores: { id: string; name: string }[];
  actors: { id: string; label: string }[];
}

const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:\d{2})?)?$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PREFIX_RE = /^[a-z0-9_.]{1,40}$/;

export function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify({ t: ts, i: id }), "utf8").toString("base64url");
}
/** The shape check lets impossible dates through ("2026-02-31"); Postgres would then raise a raw error. */
function validTs(t: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(t);
  if (!m) return false;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  if (y < 2000 || y > 2100 || h > 23 || mi > 59 || se > 59) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, se));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
  const tz = /([+-])(\d{2})(?::(\d{2}))?$/.exec(t.slice(19));
  return !tz || (Number(tz[2]) <= 14 && Number(tz[3] ?? 0) <= 59);
}
export function decodeCursor(c: string): { t: string; i: string } | null {
  if (c.length > 200) return null;
  try {
    const o = JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { t?: unknown; i?: unknown };
    if (typeof o.t === "string" && typeof o.i === "string" && TS_RE.test(o.t) && validTs(o.t) && z.uuid().safeParse(o.i).success) return { t: o.t, i: o.i };
  } catch {
    /* fall through */
  }
  return null;
}

export async function listAuditLog(db: Db, ctx: TenantContext, input: AuditFilters & { cursor?: string | null } = {}): Promise<AuditPage> {
  authorize(ctx, "audit.read");
  const t = ctx.tenantId;
  const storeId = input.storeId && z.uuid().safeParse(input.storeId).success ? input.storeId : null;
  const actor = input.actor && (input.actor === "system" || input.actor === "api_key" || z.uuid().safeParse(input.actor).success) ? input.actor : null;
  const prefix = (input.actionPrefix ?? "").trim().toLowerCase();
  if (prefix && !PREFIX_RE.test(prefix)) throw new DomainError("validation", "Use letters, numbers, dots and underscores only, for example order. or product.created.");
  const dayOk = (d: string) => DAY_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && d >= "2000-01-01" && d <= "2100-01-01" && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  const from = input.from && dayOk(input.from) ? input.from : null;
  const to = input.to && dayOk(input.to) ? input.to : null;
  if (from && to && from > to) throw new DomainError("validation", "The start date must be on or before the end date.");
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw new DomainError("validation", "That page link is not valid. Go back to the newest activity.");

  const where: SQL[] = [eq(auditLogs.tenantId, t)];
  if (storeId) where.push(eq(auditLogs.storeId, storeId));
  if (actor === "system" || actor === "api_key") where.push(eq(auditLogs.actorType, actor));
  else if (actor) where.push(and(eq(auditLogs.actorType, "user"), eq(auditLogs.actorId, actor))!);
  if (prefix) where.push(sql`starts_with(${auditLogs.action}, ${prefix})`);
  if (from) where.push(gte(auditLogs.createdAt, new Date(`${from}T00:00:00Z`)));
  if (to) where.push(lt(auditLogs.createdAt, new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000)));
  if (cursor) where.push(sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${cursor.t}::timestamptz, ${cursor.i}::uuid)`);

  const [rows, storeRows, memberRows] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        ts: sql<string>`${auditLogs.createdAt}::text`,
        storeId: auditLogs.storeId,
        actorType: auditLogs.actorType,
        actorId: auditLogs.actorId,
        action: auditLogs.action,
        summary: auditLogs.summary,
        isSensitive: auditLogs.isSensitive,
      })
      .from(auditLogs)
      .where(and(...where))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(AUDIT_PAGE_SIZE + 1),
    db.select({ id: stores.id, name: stores.name }).from(stores).where(eq(stores.tenantId, t)).orderBy(stores.name).limit(200),
    db
      .select({ id: users.id, name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.tenantId, t))
      .orderBy(users.name)
      .limit(200),
  ]);

  const storeName = new Map(storeRows.map((s) => [s.id, s.name]));
  const memberName = new Map(memberRows.map((m) => [m.id, m.name]));
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page.map((r) => {
      const line = describeAudit(r.action, r.summary, { isSensitive: r.isSensitive });
      return {
        id: r.id,
        at: r.at,
        storeName: r.storeId ? (storeName.get(r.storeId) ?? "Deleted store") : null,
        actorLabel:
          r.actorType === "user" ? (r.actorId ? (memberName.get(r.actorId) ?? "Former team member") : "Team member") : r.actorType === "api_key" ? "Website connection" : "DigiTechzo system",
        action: r.action,
        text: line.text,
        known: line.known,
      };
    }),
    nextCursor: rows.length > AUDIT_PAGE_SIZE && last ? encodeCursor(last.ts, last.id) : null,
    filters: { storeId, actor, actionPrefix: prefix, from, to },
    stores: storeRows,
    actors: memberRows.map((m) => ({ id: m.id, label: m.name })),
  };
}
