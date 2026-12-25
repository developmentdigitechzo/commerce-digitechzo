/**
 * Platform staff: view and edit the per-organization usage limits (`tenant_limits`, migration 0020).
 *
 * - Needs a signed-in, two-step-verified platform admin (`PlatformContext` comes only from `requirePlatformAdmin`).
 *   Viewing needs `platform.limits.read` (both staff roles); editing needs `platform.limits.manage` (platform owner).
 * - There are NO default values and NO plan names or prices here (D-07 is open). No row = "Unlimited (no limit set)".
 *   Removing a row is how a limit is lifted; zero is not allowed, so "reached at zero" can never be set by accident.
 * - Limits only WARN the merchant (cost plan rule 11); nothing here can block checkout or orders.
 * - Every edit needs a written reason (3 to 500 characters) and is recorded three times in ONE transaction:
 *   `tenant_limit_changes` (old/new/reason, platform only), `platform_audit_logs` (who, which organization, which limit) and the
 *   organization's own `audit_logs` (a reason-free line, so the merchant can see that the platform changed a limit).
 * - Values are bounded per limit (see LIMIT_DEFS). The reason is never shown to merchants.
 */
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { platformAdmins, tenantLimitChanges, tenantLimits, tenants, TENANT_LIMIT_KEYS, type TenantLimitKey } from "@/server/db/schema";
import { platformAuthorize, type PlatformContext } from "@/server/platform/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { recordPlatformAudit } from "./platform-auth";
import { computeTenantUsage, type LimitState } from "./usage-limits";
import { visibleText, zodFieldErrors } from "./validation";

export const LIMIT_DEFS: Record<TenantLimitKey, { label: string; unit: string; min: number; max: number }> = {
  stores: { label: "Stores", unit: "stores", min: 1, max: 10_000 },
  products: { label: "Products", unit: "products", min: 1, max: 10_000_000 },
  staff_accounts: { label: "Staff accounts", unit: "accounts", min: 1, max: 10_000 },
  orders_monthly: { label: "Orders per month", unit: "orders", min: 1, max: 100_000_000 },
  events_monthly: { label: "Events per month", unit: "events", min: 1, max: 1_000_000_000 },
};
export const LIMIT_ORDER: TenantLimitKey[] = ["stores", "products", "staff_accounts", "orders_monthly", "events_monthly"];
const UUID = z.uuid();

export interface EntitlementRow {
  key: TenantLimitKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  /** Measured usage now (this UTC month for the monthly ones). */
  usage: number | null;
  /** Null = unlimited (no row). */
  limit: number | null;
  warnPct: number | null;
  state: LimitState;
  usedPct: number | null;
  updatedAt: Date | null;
}

export interface EntitlementsView {
  tenant: { id: string; name: string };
  rows: EntitlementRow[];
  canEdit: boolean;
  changes: { id: string; limitKey: string; oldValue: number | null; newValue: number | null; reason: string; at: Date; by: string | null }[];
}

export async function getTenantEntitlements(db: Db, admin: PlatformContext, tenantId: string, now = new Date()): Promise<EntitlementsView> {
  platformAuthorize(admin, "platform.limits.read");
  if (!UUID.safeParse(tenantId).success) throw new DomainError("not_found", "Organization not found.");
  const [tenant] = await db.select({ id: tenants.id, name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) throw new DomainError("not_found", "Organization not found.");
  const [usage, limitRows, changes] = await Promise.all([
    computeTenantUsage(db, tenantId, now),
    db.select().from(tenantLimits).where(eq(tenantLimits.tenantId, tenantId)),
    db
      .select({
        id: tenantLimitChanges.id,
        limitKey: tenantLimitChanges.limitKey,
        oldValue: tenantLimitChanges.oldValue,
        newValue: tenantLimitChanges.newValue,
        reason: tenantLimitChanges.reason,
        at: tenantLimitChanges.createdAt,
        by: platformAdmins.email,
      })
      .from(tenantLimitChanges)
      .leftJoin(platformAdmins, eq(platformAdmins.id, tenantLimitChanges.adminId))
      .where(eq(tenantLimitChanges.tenantId, tenantId))
      .orderBy(desc(tenantLimitChanges.createdAt), desc(tenantLimitChanges.id))
      .limit(20),
  ]);
  const byKey = new Map(limitRows.map((l) => [l.limitKey, l]));
  const rows: EntitlementRow[] = LIMIT_ORDER.map((key) => {
    const u = usage.rows.find((r) => r.key === key);
    const l = byKey.get(key);
    const def = LIMIT_DEFS[key];
    return {
      key,
      label: def.label,
      unit: def.unit,
      min: def.min,
      max: def.max,
      usage: u?.value ?? null,
      limit: l ? l.limitValue : null,
      warnPct: l?.warnPct ?? null,
      state: u?.state ?? "no_limit",
      usedPct: u?.usedPct ?? null,
      updatedAt: l?.updatedAt ?? null,
    };
  });
  await recordPlatformAudit(db, { adminId: admin.adminId, action: "platform.limits.viewed", targetTenantId: tenantId });
  return { tenant, rows, canEdit: admin.role === "platform_owner", changes };
}

const editSchema = z.object({
  tenantId: UUID,
  limitKey: z.enum(TENANT_LIMIT_KEYS),
  mode: z.enum(["set", "remove"]),
  value: z.number().int().optional(),
  warnPct: z.number().int().min(1, "Use 1 to 100.").max(100, "Use 1 to 100.").nullable().optional(),
  reason: visibleText(3, 500, "Write a short reason (at least 3 characters)."),
});

export interface SetLimitInput {
  tenantId: string;
  limitKey: string;
  mode: "set" | "remove";
  value?: number | null;
  warnPct?: number | null;
  reason: string;
}

export async function setTenantLimit(db: Db, admin: PlatformContext, input: SetLimitInput): Promise<{ limit: number | null; warnPct: number | null }> {
  platformAuthorize(admin, "platform.limits.manage");
  const parsed = editSchema.safeParse({ ...input, value: input.value ?? undefined });
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const d = parsed.data;
  const def = LIMIT_DEFS[d.limitKey];
  if (d.mode === "set") {
    if (d.value === undefined) throw new DomainError("validation", "Enter a limit, or choose Remove limit for unlimited.", { value: "Enter a whole number." });
    if (d.value < def.min || d.value > def.max) {
      throw new DomainError("validation", `Use a whole number from ${def.min.toLocaleString("en-US")} to ${def.max.toLocaleString("en-US")}.`, {
        value: `From ${def.min.toLocaleString("en-US")} to ${def.max.toLocaleString("en-US")}.`,
      });
    }
  }
  const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, d.tenantId)).limit(1);
  if (!tenant) throw new DomainError("not_found", "Organization not found.");

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [before] = await t
      .select()
      .from(tenantLimits)
      .where(and(eq(tenantLimits.tenantId, d.tenantId), eq(tenantLimits.limitKey, d.limitKey)))
      .limit(1);
    const oldValue = before ? before.limitValue : null;
    const oldWarn = before?.warnPct ?? null;
    let newValue: number | null;
    let newWarn: number | null;
    if (d.mode === "remove") {
      if (!before) throw new DomainError("conflict", "This organization already has no limit for that item.");
      newValue = null;
      newWarn = null;
      await t.delete(tenantLimits).where(and(eq(tenantLimits.tenantId, d.tenantId), eq(tenantLimits.limitKey, d.limitKey)));
    } else {
      newValue = d.value!;
      newWarn = d.warnPct ?? null;
      if (before && oldValue === newValue && oldWarn === newWarn) throw new DomainError("conflict", "Nothing changed: those values are already saved.");
      await t
        .insert(tenantLimits)
        .values({ tenantId: d.tenantId, limitKey: d.limitKey, limitValue: newValue, warnPct: newWarn })
        .onConflictDoUpdate({ target: [tenantLimits.tenantId, tenantLimits.limitKey], set: { limitValue: newValue, warnPct: newWarn, updatedAt: new Date() } });
    }
    await t.insert(tenantLimitChanges).values({
      tenantId: d.tenantId,
      adminId: admin.adminId,
      limitKey: d.limitKey,
      oldValue,
      newValue,
      oldWarnPct: oldWarn,
      newWarnPct: newWarn,
      reason: d.reason,
    });
    await recordPlatformAudit(t, { adminId: admin.adminId, action: d.mode === "remove" ? "platform.limit.removed" : "platform.limit.set", targetTenantId: d.tenantId, subject: d.limitKey });
    await recordAudit(t, {
      tenantId: d.tenantId,
      actorType: "system",
      actorId: null,
      action: "limits.changed_by_platform",
      targetType: "tenant_limit",
      summary: { limitKey: d.limitKey, from: oldValue ?? "unlimited", to: newValue ?? "unlimited" },
    });
    return { limit: newValue, warnPct: newWarn };
  });
}
