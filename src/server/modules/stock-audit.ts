/**
 * Stock audit (physical count). Session: draft -> counting -> reviewed -> applied (or cancelled).
 *
 *  - Starting a count snapshots every TRACKED, non-archived variant (at most STOCK_AUDIT_MAX_LINES).
 *  - Staff enter the counted quantity per variant. An uncounted line is never changed.
 *  - Review refreshes the system quantity once and fixes the variance report (counted - system).
 *  - Applying writes one stock movement per variance (reason "stock_audit") through the shared atomic stock
 *    mutation, all or nothing, and only once: the status flip reviewed -> applied is the guard.
 * Sales made while counting are not subtracted from a count: pause billing or recount those items. The
 * report says so; nothing is hidden.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { inventoryLevels, products, stockAuditLines, stockAudits, variants, STOCK_AUDIT_MAX_LINES, type StockAudit, type StockAuditLine, type StockAuditStatus } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { applyStockDelta } from "./catalogue";
import { DomainError } from "./errors";
import { asDb, assertUuid, isUniqueViolation, merchantNativeStore, parse } from "./order-core";

const CONTROL = /[\u0000-\u001f\u007f]/;
const OPEN: StockAuditStatus[] = ["draft", "counting", "reviewed"];
const MAX_QTY = 1_000_000;

export interface AuditLineView extends StockAuditLine {
  /** counted - system; null while uncounted. */
  variance: number | null;
}
export interface AuditReport {
  audit: StockAudit;
  lines: AuditLineView[];
  totals: { lines: number; counted: number; uncounted: number; withVariance: number; surplusUnits: number; shortUnits: number; netUnits: number };
}

const variance = (l: Pick<StockAuditLine, "countedQty" | "systemQty">) => (l.countedQty === null ? null : l.countedQty - l.systemQty);

function report(audit: StockAudit, lines: StockAuditLine[]): AuditReport {
  const views = lines.map((l) => ({ ...l, variance: variance(l) }));
  const counted = views.filter((l) => l.variance !== null);
  const off = counted.filter((l) => l.variance !== 0);
  return {
    audit,
    lines: views,
    totals: {
      lines: views.length,
      counted: counted.length,
      uncounted: views.length - counted.length,
      withVariance: off.length,
      surplusUnits: off.filter((l) => l.variance! > 0).reduce((s, l) => s + l.variance!, 0),
      shortUnits: off.filter((l) => l.variance! < 0).reduce((s, l) => s + -l.variance!, 0),
      netUnits: off.reduce((s, l) => s + l.variance!, 0),
    },
  };
}

async function loadAudit(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<StockAudit> {
  assertUuid(auditId, "Stock audit");
  const [a] = await db.select().from(stockAudits).where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId))).limit(1);
  if (!a) throw new DomainError("not_found", "Stock audit not found.");
  return a;
}

async function loadLines(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<StockAuditLine[]> {
  return db
    .select()
    .from(stockAuditLines)
    .where(and(eq(stockAuditLines.tenantId, ctx.tenantId), eq(stockAuditLines.storeId, storeId), eq(stockAuditLines.auditId, auditId)))
    .orderBy(asc(stockAuditLines.label), asc(stockAuditLines.sku))
    .limit(STOCK_AUDIT_MAX_LINES);
}

const auditLog = (db: Db, ctx: TenantContext, storeId: string, action: string, auditId: string, summary?: Record<string, unknown>) =>
  recordAudit(db, { tenantId: ctx.tenantId, storeId, actorType: "user", actorId: ctx.userId, action, targetType: "stock_audit", targetId: auditId, summary });

export async function createStockAudit(db: Db, ctx: TenantContext, storeId: string, titleInput?: string): Promise<StockAudit> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const title = parse(z.string().trim().max(100).refine((v) => !CONTROL.test(v), "Remove special characters.").optional(), titleInput || undefined) ?? `Stock count ${new Date().toISOString().slice(0, 10)}`;
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const [open] = await t.select({ id: stockAudits.id }).from(stockAudits).where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), inArray(stockAudits.status, OPEN))).limit(1);
    if (open) throw new DomainError("conflict", "A stock audit is already in progress. Finish or cancel it before starting another.");
    const [a] = await t.insert(stockAudits).values({ tenantId: ctx.tenantId, storeId, title: title || "Stock count", createdByUserId: ctx.userId }).returning();
    await auditLog(t, ctx, storeId, "stock_audit.created", a!.id, { title: a!.title });
    return a!;
  }).catch((e) => {
    // Two people started at the same moment: the one-open-audit index lets a single one through.
    if (isUniqueViolation(e)) throw new DomainError("conflict", "A stock audit is already in progress. Finish or cancel it before starting another.");
    throw e;
  });
}

/** draft -> counting: snapshots the tracked variants. */
export async function startCounting(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<AuditReport> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const existing = await loadAudit(db, ctx, storeId, auditId);
  if (existing.status === "counting") return report(existing, await loadLines(db, ctx, storeId, auditId));
  if (existing.status !== "draft") throw new DomainError("invalid_transition", `A stock audit that is "${existing.status}" cannot start counting.`);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const [a] = await t
      .update(stockAudits)
      .set({ status: "counting", startedAt: now, updatedAt: now })
      .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId), eq(stockAudits.status, "draft")))
      .returning();
    if (!a) throw new DomainError("conflict", "This stock audit changed while you were updating it. Refresh and try again.");
    const rows = await t
      .select({ variantId: variants.id, sku: variants.sku, productName: products.name, title: variants.title, onHand: inventoryLevels.onHand })
      .from(variants)
      .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
      .innerJoin(inventoryLevels, and(eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId), eq(inventoryLevels.variantId, variants.id)))
      .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.trackStock, true), isNull(variants.archivedAt), sql`${products.status} <> 'archived'`))
      .orderBy(asc(products.name), asc(variants.sku))
      .limit(STOCK_AUDIT_MAX_LINES + 1);
    if (rows.length === 0) throw new DomainError("validation", "There are no stock-tracked items to count. Add products with stock tracking on first.");
    if (rows.length > STOCK_AUDIT_MAX_LINES) {
      throw new DomainError("validation", `A stock audit holds at most ${STOCK_AUDIT_MAX_LINES} items. Archive items you no longer sell, or count in smaller groups later.`);
    }
    for (let i = 0; i < rows.length; i += 500) {
      await t.insert(stockAuditLines).values(
        rows.slice(i, i + 500).map((r) => ({
          tenantId: ctx.tenantId,
          storeId,
          auditId,
          variantId: r.variantId,
          sku: r.sku,
          label: `${r.productName}${r.title && r.title.toLowerCase() !== "default" ? ` (${r.title})` : ""}`,
          systemQty: r.onHand,
        })),
      );
    }
    await auditLog(t, ctx, storeId, "stock_audit.counting_started", auditId, { lines: rows.length });
    return report(a, await loadLines(t, ctx, storeId, auditId));
  });
}

const countsSchema = z
  .array(z.object({ variantId: z.uuid(), countedQty: z.number({ error: "Enter a whole number." }).int("Enter a whole number.").min(0, "A count cannot be negative.").max(MAX_QTY, "That number is too large.").nullable() }))
  .min(1)
  .max(STOCK_AUDIT_MAX_LINES);

/** Saves counted quantities (null clears a count). Only while counting. */
export async function saveCounts(db: Db, ctx: TenantContext, storeId: string, auditId: string, countsInput: z.input<typeof countsSchema>): Promise<{ saved: number }> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const counts = parse(countsSchema, countsInput);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const [a] = await t.select().from(stockAudits).where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId))).for("update").limit(1);
    if (!a) throw new DomainError("not_found", "Stock audit not found.");
    if (a.status !== "counting") throw new DomainError("conflict", a.status === "applied" ? "This audit was already applied and cannot change." : `Counts can only be entered while counting (this audit is "${a.status}").`);
    let saved = 0;
    for (const c of counts) {
      const rows = await t
        .update(stockAuditLines)
        .set({ countedQty: c.countedQty, updatedAt: new Date() })
        .where(and(eq(stockAuditLines.tenantId, ctx.tenantId), eq(stockAuditLines.storeId, storeId), eq(stockAuditLines.auditId, auditId), eq(stockAuditLines.variantId, c.variantId)))
        .returning({ id: stockAuditLines.id });
      saved += rows.length;
    }
    return { saved };
  });
}

/** counting -> reviewed: refreshes the system quantities once; the variance report is fixed from here. */
export async function reviewStockAudit(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<AuditReport> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const existing = await loadAudit(db, ctx, storeId, auditId);
  if (existing.status === "reviewed") return report(existing, await loadLines(db, ctx, storeId, auditId));
  if (existing.status !== "counting") throw new DomainError("invalid_transition", `A stock audit that is "${existing.status}" cannot be reviewed.`);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const lines = await loadLines(t, ctx, storeId, auditId);
    if (!lines.some((l) => l.countedQty !== null)) throw new DomainError("validation", "Enter at least one counted quantity before reviewing.");
    const [a] = await t
      .update(stockAudits)
      .set({ status: "reviewed", reviewedAt: now, updatedAt: now })
      .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId), eq(stockAudits.status, "counting")))
      .returning();
    if (!a) throw new DomainError("conflict", "This stock audit changed while you were updating it. Refresh and try again.");
    await t.execute(sql`
      update ${stockAuditLines} l
      set system_qty = il.on_hand, updated_at = now()
      from ${inventoryLevels} il
      where l.tenant_id = ${ctx.tenantId} and l.store_id = ${storeId} and l.audit_id = ${auditId}
        and il.tenant_id = l.tenant_id and il.store_id = l.store_id and il.variant_id = l.variant_id`);
    const fresh = await loadLines(t, ctx, storeId, auditId);
    const r = report(a, fresh);
    await auditLog(t, ctx, storeId, "stock_audit.reviewed", auditId, { counted: r.totals.counted, withVariance: r.totals.withVariance, netUnits: r.totals.netUnits });
    return r;
  });
}

/** reviewed -> counting again (recount). */
export async function reopenCounting(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<StockAudit> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const [a] = await db
    .update(stockAudits)
    .set({ status: "counting", reviewedAt: null, updatedAt: new Date() })
    .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId), eq(stockAudits.status, "reviewed")))
    .returning();
  if (!a) {
    const cur = await loadAudit(db, ctx, storeId, auditId);
    if (cur.status === "counting") return cur;
    throw new DomainError("invalid_transition", `A stock audit that is "${cur.status}" cannot go back to counting.`);
  }
  return a;
}

export async function cancelStockAudit(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<StockAudit> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const [a] = await db
    .update(stockAudits)
    .set({ status: "cancelled", cancelledAt: new Date(), updatedAt: new Date() })
    .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId), inArray(stockAudits.status, OPEN)))
    .returning();
  if (!a) {
    const cur = await loadAudit(db, ctx, storeId, auditId);
    if (cur.status === "cancelled") return cur;
    throw new DomainError("invalid_transition", `A stock audit that is "${cur.status}" cannot be cancelled.`);
  }
  await auditLog(db, ctx, storeId, "stock_audit.cancelled", auditId);
  return a;
}

/**
 * reviewed -> applied. Applying changes stock, so it needs `catalogue.write` on top of `stock.audit`
 * (owner, admin, manager): staff count, a manager approves. One movement per variance, reason "stock_audit",
 * idempotent per (audit, variant); the whole apply rolls back if any line cannot be applied.
 */
export async function applyStockAudit(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<AuditReport> {
  authorize(ctx, "stock.audit");
  authorize(ctx, "catalogue.write");
  await merchantNativeStore(db, ctx, storeId);
  const existing = await loadAudit(db, ctx, storeId, auditId);
  if (existing.status === "applied") throw new DomainError("conflict", "This stock audit was already applied. It cannot be applied twice.");
  if (existing.status !== "reviewed") throw new DomainError("invalid_transition", `Review the counts first. This audit is "${existing.status}".`);
  return db.transaction(async (tx) => {
    const t = asDb(tx);
    const now = new Date();
    const [a] = await t
      .update(stockAudits)
      .set({ status: "applied", appliedAt: now, appliedByUserId: ctx.userId, updatedAt: now })
      .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), eq(stockAudits.id, auditId), eq(stockAudits.status, "reviewed")))
      .returning();
    if (!a) throw new DomainError("conflict", "This stock audit was already applied or changed. Refresh to see its current state.");
    const lines = (await loadLines(t, ctx, storeId, auditId)).sort((x, y) => (x.variantId < y.variantId ? -1 : 1));
    let moved = 0;
    const stillTracked = new Set(
      (await t.select({ id: variants.id }).from(variants).where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.trackStock, true), inArray(variants.id, lines.map((x) => x.variantId))))).map((r) => r.id),
    );
    for (const l of lines) {
      if (l.countedQty === null) continue;
      // A variant switched to "do not track stock" after the snapshot keeps its quantity untouched.
      if (!stillTracked.has(l.variantId)) continue;
      const delta = l.countedQty - l.systemQty;
      await t.update(stockAuditLines).set({ appliedDelta: delta, updatedAt: now }).where(and(eq(stockAuditLines.tenantId, ctx.tenantId), eq(stockAuditLines.storeId, storeId), eq(stockAuditLines.id, l.id)));
      if (delta === 0) continue;
      try {
        await applyStockDelta(t, { tenantId: ctx.tenantId, storeId, variantId: l.variantId, delta, reason: "stock_audit", note: `Stock audit: ${a.title}`.slice(0, 200), actorType: "user", actorId: ctx.userId, idempotencyKey: `stock-audit:${auditId}:${l.variantId}` });
      } catch (e) {
        if (e instanceof DomainError && e.code === "conflict") {
          throw new DomainError("conflict", `${l.sku}: stock changed after the review, so the count cannot be applied without going below zero. Nothing was changed. Reopen counting and recount.`);
        }
        throw e;
      }
      moved += 1;
    }
    await auditLog(t, ctx, storeId, "stock_audit.applied", auditId, { adjustments: moved, lines: lines.length });
    return report(a, await loadLines(t, ctx, storeId, auditId));
  });
}

export async function getStockAudit(db: Db, ctx: TenantContext, storeId: string, auditId: string): Promise<AuditReport> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const a = await loadAudit(db, ctx, storeId, auditId);
  return report(a, await loadLines(db, ctx, storeId, auditId));
}

export async function listStockAudits(db: Db, ctx: TenantContext, storeId: string, limit = 20): Promise<StockAudit[]> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  return db
    .select()
    .from(stockAudits)
    .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId)))
    .orderBy(desc(stockAudits.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

/** The audit in progress (if any) with its totals, for status views and the assistant. */
export async function currentStockAudit(db: Db, ctx: TenantContext, storeId: string): Promise<AuditReport | null> {
  authorize(ctx, "stock.audit");
  await merchantNativeStore(db, ctx, storeId);
  const [a] = await db
    .select()
    .from(stockAudits)
    .where(and(eq(stockAudits.tenantId, ctx.tenantId), eq(stockAudits.storeId, storeId), inArray(stockAudits.status, OPEN)))
    .orderBy(desc(stockAudits.createdAt))
    .limit(1);
  return a ? report(a, await loadLines(db, ctx, storeId, a.id)) : null;
}
