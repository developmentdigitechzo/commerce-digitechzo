import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/factory";
import { auditLogs, stores, type Role } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { createNativeStore } from "@/server/modules/stores";
import { createProduct } from "@/server/modules/catalogue";
import { AUDIT_PAGE_SIZE, decodeCursor, listAuditLog } from "@/server/modules/audit-log";
import { can } from "@/server/tenancy/permissions";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
let n = 0;
async function shop() {
  const ctx = await makeTenant(db, "aud");
  const store = await createNativeStore(db, ctx, { name: `Aud ${++n}`, country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  return { ctx, store };
}

describe("activity log: permission and isolation", () => {
  it("audit.read is owner and admin only", async () => {
    const s = await shop();
    for (const r of ["owner", "admin"] as Role[]) {
      expect(can(r, "audit.read")).toBe(true);
      await expect(listAuditLog(db, asRole(s.ctx, r))).resolves.toBeTruthy();
    }
    for (const r of ["manager", "staff", "analyst"] as Role[]) {
      expect(can(r, "audit.read"), r).toBe(false);
      await expect(listAuditLog(db, asRole(s.ctx, r))).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("never returns another workspace's rows, filters, stores or members", async () => {
    const a = await shop();
    const b = await shop();
    await createProduct(db, a.ctx, a.store.id, { name: "A only", basePriceMinor: 100, status: "active" });
    await createProduct(db, b.ctx, b.store.id, { name: "B only", basePriceMinor: 100, status: "active" });
    const pa = await listAuditLog(db, a.ctx);
    const pb = await listAuditLog(db, b.ctx);
    expect(pa.rows.length).toBeGreaterThan(0);
    const idsA = new Set(pa.rows.map((r) => r.id));
    for (const r of pb.rows) expect(idsA.has(r.id)).toBe(false);
    expect(pa.stores.map((x) => x.id)).toEqual([a.store.id]);
    expect(pa.actors.map((x) => x.id)).toEqual([a.ctx.userId]);
    // Forcing B's store or user as a filter in A's workspace returns nothing.
    expect((await listAuditLog(db, a.ctx, { storeId: b.store.id })).rows).toEqual([]);
    expect((await listAuditLog(db, a.ctx, { actor: b.ctx.userId })).rows).toEqual([]);
    // A cursor taken from B's page cannot reveal B's rows through A.
    const bOnly = await listAuditLog(db, b.ctx);
    const cur = bOnly.nextCursor;
    if (cur) expect((await listAuditLog(db, a.ctx, { cursor: cur })).rows.every((r) => idsA.has(r.id))).toBe(true);
  });
});

describe("activity log: sentences, filters, paging", () => {
  it("shows real actions as plain sentences with the person's name and the store", async () => {
    const s = await shop();
    await createProduct(db, s.ctx, s.store.id, { name: "Shirt", basePriceMinor: 100, status: "active" });
    const page = await listAuditLog(db, s.ctx, { actionPrefix: "product." });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({ action: "product.created", known: true, actorLabel: "User aud" });
    expect(page.rows[0]!.storeName).toBe(s.store.name);
    expect(page.rows[0]!.text).toMatch(/^A product was added/);
    const created = await listAuditLog(db, s.ctx, { actionPrefix: "store.created" });
    expect(created.rows[0]!.text).toBe("A store was created.");
    // "_" in a prefix is a literal, not a wildcard: "store_created" matches nothing.
    expect((await listAuditLog(db, s.ctx, { actionPrefix: "store_created" })).rows).toEqual([]);
  });

  it("unknown actions show the raw action name and never their summary; secrets never leave", async () => {
    const s = await shop();
    await db.insert(auditLogs).values([
      { tenantId: s.ctx.tenantId, storeId: s.store.id, actorType: "user", actorId: s.ctx.userId, action: "future.thing_happened", summary: { token: "TOPSECRET1", orderNumber: 4 } },
      { tenantId: s.ctx.tenantId, storeId: s.store.id, actorType: "api_key", actorId: "k1", action: "api_key.rotated", summary: { keyPrefix: "SECRETPREFIX", keyHint: "HINT9" }, isSensitive: true },
      { tenantId: s.ctx.tenantId, storeId: s.store.id, actorType: "user", actorId: s.ctx.userId, action: "integration.credentials_saved", summary: { provider: "woocommerce", keyHint: "LAST4HINT", webhookSecret: "WHSECRET" }, isSensitive: true },
      { tenantId: s.ctx.tenantId, storeId: s.store.id, actorType: "user", actorId: s.ctx.userId, action: "assistant.action", summary: { idempotencyKey: "IDEMKEY", conversationId: "CONVID" } },
    ]);
    const page = await listAuditLog(db, s.ctx);
    const text = JSON.stringify(page);
    for (const secret of ["TOPSECRET1", "SECRETPREFIX", "HINT9", "LAST4HINT", "WHSECRET", "IDEMKEY", "CONVID"]) expect(text, secret).not.toContain(secret);
    const unknown = page.rows.find((r) => r.action === "future.thing_happened")!;
    expect(unknown).toMatchObject({ text: "future.thing_happened", known: false });
    expect(page.rows.find((r) => r.action === "api_key.rotated")!.actorLabel).toBe("Website connection");
    // The row shape carries only these keys (no raw summary, trace or target ids).
    expect(Object.keys(page.rows[0]!).sort()).toEqual(["action", "actorLabel", "at", "id", "known", "storeName", "text"]);
  });

  it("filters by store, person, system and UTC dates", async () => {
    const s = await shop();
    const second = await createNativeStore(db, s.ctx, { name: "Second", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    await db.insert(auditLogs).values([
      { tenantId: s.ctx.tenantId, storeId: second.id, actorType: "system", action: "order.placed", summary: { orderNumber: 1 }, createdAt: new Date("2026-03-01T23:59:59Z") },
      { tenantId: s.ctx.tenantId, storeId: second.id, actorType: "system", action: "order.placed", summary: { orderNumber: 2 }, createdAt: new Date("2026-03-02T00:00:00Z") },
    ]);
    const onlySecond = await listAuditLog(db, s.ctx, { storeId: second.id });
    expect(onlySecond.rows.every((r) => r.storeName === "Second")).toBe(true);
    const sys = await listAuditLog(db, s.ctx, { actor: "system" });
    expect(sys.rows.every((r) => r.actorLabel === "DigiTechzo system")).toBe(true);
    const day = await listAuditLog(db, s.ctx, { from: "2026-03-02", to: "2026-03-02" });
    expect(day.rows.map((r) => r.text)).toEqual(["Order #2 was placed."]);
    const me = await listAuditLog(db, s.ctx, { actor: s.ctx.userId });
    expect(me.rows.length).toBeGreaterThan(0);
    expect(me.rows.every((r) => r.actorLabel === "User aud")).toBe(true);
  });

  it("pages 50 at a time newest first with a cursor that skips and repeats nothing, even with identical timestamps", async () => {
    const s = await shop();
    const t = new Date("2026-04-01T10:00:00.000Z");
    const rows = Array.from({ length: 125 }, (_, i) => ({
      tenantId: s.ctx.tenantId,
      storeId: s.store.id,
      actorType: "system" as const,
      action: "order.placed",
      summary: { orderNumber: i + 1 },
      // 3 rows share every timestamp, so ordering must use the id as tie-breaker.
      createdAt: new Date(t.getTime() + Math.floor(i / 3) * 1000),
    }));
    await db.insert(auditLogs).values(rows);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const p = await listAuditLog(db, s.ctx, { actionPrefix: "order.", cursor });
      expect(p.rows.length).toBeLessThanOrEqual(AUDIT_PAGE_SIZE);
      if (p.nextCursor) expect(p.rows).toHaveLength(AUDIT_PAGE_SIZE);
      seen.push(...p.rows.map((r) => r.id));
      cursor = p.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(125);
    expect(new Set(seen).size).toBe(125);
  });

  it("refuses a malformed cursor, a bad action prefix and reversed dates with plain messages", async () => {
    const s = await shop();
    await expect(listAuditLog(db, s.ctx, { cursor: "not-a-cursor" })).rejects.toMatchObject({ code: "validation" });
    await expect(listAuditLog(db, s.ctx, { cursor: Buffer.from(JSON.stringify({ t: "x; drop table audit_logs", i: "y" })).toString("base64url") })).rejects.toMatchObject({ code: "validation" });
    await expect(listAuditLog(db, s.ctx, { actionPrefix: "order.%' or 1=1" })).rejects.toMatchObject({ code: "validation" });
    await expect(listAuditLog(db, s.ctx, { from: "2026-05-02", to: "2026-05-01" })).rejects.toMatchObject({ code: "validation" });
    expect(decodeCursor("x".repeat(500))).toBeNull();
    // Junk store / actor values are ignored rather than reaching the database.
    await expect(listAuditLog(db, s.ctx, { storeId: "nope", actor: "also nope" })).resolves.toBeTruthy();
  });
});

describe("audit log: tampered input never reaches the database as a raw error", () => {
  it("impossible cursors and day filters are refused or ignored cleanly", async () => {
    const t = await makeTenant(db, "al-tamper");
    const enc = (ts: string) => Buffer.from(JSON.stringify({ t: ts, i: "00000000-0000-4000-8000-000000000000" })).toString("base64url");
    for (const ts of ["9999-99-99 99:99:99", "2026-02-31 00:00:00", "2026-06-15 25:61:61", "0000-00-00 00:00:00"]) {
      await expect(listAuditLog(db, t, { cursor: enc(ts) })).rejects.toMatchObject({ code: "validation" });
    }
    await expect(listAuditLog(db, t, { from: "0000-01-01" })).resolves.toBeTruthy();
    await expect(listAuditLog(db, t, { to: "9999-12-31" })).resolves.toBeTruthy();
  });
});
