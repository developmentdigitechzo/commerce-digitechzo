import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, platformAuditLogs, tenantLimitChanges, tenantLimits, type Role } from "@/server/db/schema";
import { createPlatformAdmin, resolvePlatformSession } from "@/server/modules/platform-auth";
import { LIMIT_DEFS, getTenantEntitlements, setTenantLimit } from "@/server/modules/platform-limits";
import { getTenantUsage } from "@/server/modules/usage-limits";
import { listAuditLog } from "@/server/modules/audit-log";
import { createNativeStore } from "@/server/modules/stores";
import { RateLimiter } from "@/server/security/rate-limit";
import { platformCan } from "@/server/platform/permissions";
import { freshDb, makeTenant } from "../helpers";
import { signInWith2fa } from "../platform-2fa-helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
const PASSWORD = "Correct-Horse-Battery-9";
let n = 0;
const roomy = () => ({ perIp: new RateLimiter(1000, 1000), perEmail: new RateLimiter(1000, 1000) });
async function admin(role: "platform_owner" | "platform_support_readonly" = "platform_owner") {
  const email = `lim${++n}-${Date.now()}@example.test`;
  await createPlatformAdmin(db, { email, name: "Staff", password: PASSWORD, role });
  const s = await signInWith2fa(db, email, PASSWORD, "203.0.113.9", roomy());
  return (await resolvePlatformSession(db, s.token))!;
}
const input = (tenantId: string, over: Record<string, unknown> = {}) => ({ tenantId, limitKey: "products", mode: "set" as const, value: 100, warnPct: 80, reason: "Agreed with the merchant", ...over });
const rowsFor = (tenantId: string) => db.select().from(tenantLimits).where(eq(tenantLimits.tenantId, tenantId));

describe("platform entitlements: reading", () => {
  it("shows every limit as unlimited with real usage when nothing is set (no hardcoded defaults)", async () => {
    const t = await makeTenant(db, "ent");
    await createNativeStore(db, t, { name: "One", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    const a = await admin();
    const v = await getTenantEntitlements(db, a, t.tenantId);
    expect(v.rows.map((r) => r.key)).toEqual(["stores", "products", "staff_accounts", "orders_monthly", "events_monthly"]);
    expect(v.rows.every((r) => r.limit === null && r.state === "no_limit")).toBe(true);
    expect(v.rows.find((r) => r.key === "stores")!.usage).toBe(1);
    expect(v.rows.find((r) => r.key === "staff_accounts")!.usage).toBe(1);
    expect(v.canEdit).toBe(true);
    expect(await rowsFor(t.tenantId)).toEqual([]);
    expect(JSON.stringify(LIMIT_DEFS)).not.toMatch(/starter|pro\b|enterprise|premium|₹|\$|price|plan/i);
    const [viewed] = await db.select().from(platformAuditLogs).where(and(eq(platformAuditLogs.action, "platform.limits.viewed"), eq(platformAuditLogs.targetTenantId, t.tenantId)));
    expect(viewed).toBeTruthy();
  });

  it("unknown or malformed organization ids are not_found", async () => {
    const a = await admin();
    await expect(getTenantEntitlements(db, a, "nope")).rejects.toMatchObject({ code: "not_found" });
    await expect(getTenantEntitlements(db, a, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("platform entitlements: editing", () => {
  it("sets, changes and removes a limit with a reason; every edit is logged three ways", async () => {
    const t = await makeTenant(db, "ent");
    const a = await admin();
    await setTenantLimit(db, a, input(t.tenantId));
    expect(await rowsFor(t.tenantId)).toMatchObject([{ limitKey: "products", limitValue: 100, warnPct: 80 }]);
    // The merchant's own Usage screen now shows it (warn only, never blocks).
    const u = await getTenantUsage(db, t);
    expect(u.rows.find((r) => r.key === "products")).toMatchObject({ limit: 100, warnAtPct: 80 });

    await setTenantLimit(db, a, input(t.tenantId, { value: 250, warnPct: null, reason: "Upgrade request" }));
    expect((await rowsFor(t.tenantId))[0]).toMatchObject({ limitValue: 250, warnPct: null });
    await setTenantLimit(db, a, input(t.tenantId, { mode: "remove", value: undefined, reason: "Back to unlimited" }));
    expect(await rowsFor(t.tenantId)).toEqual([]);

    const ledger = await db.select().from(tenantLimitChanges).where(eq(tenantLimitChanges.tenantId, t.tenantId)).orderBy(tenantLimitChanges.createdAt);
    expect(ledger.map((c) => [c.oldValue, c.newValue, c.reason])).toEqual([
      [null, 100, "Agreed with the merchant"],
      [100, 250, "Upgrade request"],
      [250, null, "Back to unlimited"],
    ]);
    expect(ledger.every((c) => c.adminId === a.adminId)).toBe(true);
    const plat = await db.select().from(platformAuditLogs).where(and(eq(platformAuditLogs.targetTenantId, t.tenantId), eq(platformAuditLogs.adminId, a.adminId)));
    expect(plat.map((p) => p.action).filter((x) => x.startsWith("platform.limit.")).sort()).toEqual(["platform.limit.removed", "platform.limit.set", "platform.limit.set"]);
    expect(plat.every((p) => p.subject === null || p.subject === "products")).toBe(true);
    const tenantLog = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, t.tenantId), eq(auditLogs.action, "limits.changed_by_platform")));
    expect(tenantLog).toHaveLength(3);

    // The merchant sees a reason-free sentence on their Activity page.
    const page = await listAuditLog(db, t, { actionPrefix: "limits." });
    expect(page.rows.map((r) => r.text)).toContain("The platform changed your limit for products to 250.");
    expect(JSON.stringify(page)).not.toContain("Upgrade request");
    expect(JSON.stringify(page)).not.toContain("Agreed with");
  });

  it("requires a reason and keeps values inside the bounds", async () => {
    const t = await makeTenant(db, "ent");
    const a = await admin();
    for (const reason of ["", "  ", "ab", "x".repeat(501), "bad\u0000text"]) {
      await expect(setTenantLimit(db, a, input(t.tenantId, { reason })), JSON.stringify(reason).slice(0, 20)).rejects.toMatchObject({ code: "validation" });
    }
    const bad: [string, unknown, unknown?][] = [
      ["products", 0],
      ["products", -5],
      ["products", 10_000_001],
      ["products", 1.5],
      ["stores", 10_001],
      ["staff_accounts", 10_001],
      ["orders_monthly", 100_000_001],
      ["events_monthly", 1_000_000_001],
      ["products", 10, 0],
      ["products", 10, 101],
      ["products", 10, 5.5],
    ];
    for (const [limitKey, value, warnPct] of bad) {
      await expect(setTenantLimit(db, a, input(t.tenantId, { limitKey, value, warnPct: warnPct ?? null })), `${limitKey} ${String(value)} ${String(warnPct)}`).rejects.toMatchObject({ code: "validation" });
    }
    await expect(setTenantLimit(db, a, input(t.tenantId, { limitKey: "price_plan" }))).rejects.toMatchObject({ code: "validation" });
    await expect(setTenantLimit(db, a, input(t.tenantId, { value: undefined }))).rejects.toMatchObject({ code: "validation" });
    await expect(setTenantLimit(db, a, input("not-a-uuid"))).rejects.toMatchObject({ code: "validation" });
    // Boundary values are accepted.
    await setTenantLimit(db, a, input(t.tenantId, { limitKey: "stores", value: 10_000, warnPct: 100 }));
    await setTenantLimit(db, a, input(t.tenantId, { limitKey: "events_monthly", value: 1 }));
    expect(await rowsFor(t.tenantId)).toHaveLength(2);
    // Nothing was written by the refused attempts.
    expect(await db.select().from(tenantLimitChanges).where(eq(tenantLimitChanges.tenantId, t.tenantId))).toHaveLength(2);
  });

  it("refuses no-op edits, removing what is not set, and unknown organizations", async () => {
    const t = await makeTenant(db, "ent");
    const a = await admin();
    await expect(setTenantLimit(db, a, input(t.tenantId, { mode: "remove" }))).rejects.toMatchObject({ code: "conflict" });
    await setTenantLimit(db, a, input(t.tenantId));
    await expect(setTenantLimit(db, a, input(t.tenantId))).rejects.toMatchObject({ code: "conflict" });
    await expect(setTenantLimit(db, a, input("00000000-0000-4000-8000-000000000000"))).rejects.toMatchObject({ code: "not_found" });
    expect(await db.select().from(tenantLimitChanges).where(eq(tenantLimitChanges.tenantId, t.tenantId))).toHaveLength(1);
  });

  it("an edit only touches the chosen organization", async () => {
    const t1 = await makeTenant(db, "ent");
    const t2 = await makeTenant(db, "ent");
    const a = await admin();
    await setTenantLimit(db, a, input(t1.tenantId));
    expect(await rowsFor(t2.tenantId)).toEqual([]);
    expect((await getTenantEntitlements(db, a, t2.tenantId)).rows.every((r) => r.limit === null)).toBe(true);
  });
});

describe("platform entitlements: who can reach it", () => {
  it("read-only staff can view but not edit", async () => {
    const t = await makeTenant(db, "ent");
    const ro = await admin("platform_support_readonly");
    expect(platformCan("platform_support_readonly", "platform.limits.read")).toBe(true);
    expect(platformCan("platform_support_readonly", "platform.limits.manage")).toBe(false);
    expect((await getTenantEntitlements(db, ro, t.tenantId)).canEdit).toBe(false);
    await expect(setTenantLimit(db, ro, input(t.tenantId))).rejects.toMatchObject({ code: "forbidden" });
    expect(await rowsFor(t.tenantId)).toEqual([]);
  });

  it("a merchant session is not a platform session, whatever its role", async () => {
    const t = await makeTenant(db, "ent");
    // The merchant's token resolves to no platform identity, so requirePlatformAdmin would redirect to /platform/login.
    expect(await resolvePlatformSession(db, t.token)).toBeNull();
    expect(await resolvePlatformSession(db, "")).toBeNull();
    // And no merchant role appears in the platform matrix: forging a role name gives nothing.
    for (const r of ["owner", "admin", "manager", "staff", "analyst"] as Role[]) {
      expect(platformCan(r as never, "platform.limits.read")).toBe(false);
      expect(platformCan(r as never, "platform.limits.manage")).toBe(false);
    }
    await expect(getTenantEntitlements(db, { adminId: t.userId, email: t.email, role: "owner" as never }, t.tenantId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(setTenantLimit(db, { adminId: t.userId, email: t.email, role: "owner" as never }, input(t.tenantId))).rejects.toMatchObject({ code: "forbidden" });
  });
});
