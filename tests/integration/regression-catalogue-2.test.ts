import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/factory";
import { createNativeStore } from "@/server/modules/stores";
import { adjustStock, archiveProduct, createCategory, createProduct, createVariant, getProduct, listProducts, updateProduct, updateVariant, listStockMovements, archiveVariant } from "@/server/modules/catalogue";
import { FakeMessageSender } from "@/server/modules/message-sender";
import { processDueRuns } from "@/server/modules/automation-engine";
import { freshDb, makeTenant } from "../helpers";
let db: Db;
beforeAll(async () => { db = await freshDb(); });
const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "zz") { const ctx = await makeTenant(db, label); const store = await createNativeStore(db, ctx, profile); return { ctx, store }; }

describe("catalogue 2", () => {
  it("concurrent removes never oversell", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "CC1", title: "x", initialStock: 5 });
    const res = await Promise.allSettled(Array.from({ length: 10 }, () => adjustStock(db, ctx, store.id, variant.id, { delta: -1, reason: "sold" })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    const mv = await listStockMovements(db, ctx, store.id, variant.id, 100);
    expect(mv.reduce((s, m) => s + m.delta, 0)).toBe(0);
  });
  it("same SKU / slug in two tenants is fine; same tenant two stores fine", async () => {
    const a = await setup("sa"); const b = await setup("sb");
    const pa = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1 });
    const pb = await createProduct(db, b.ctx, b.store.id, { name: "Scarf", basePriceMinor: 1 });
    await createVariant(db, a.ctx, a.store.id, pa.id, { sku: "X-1", title: "x" });
    await createVariant(db, b.ctx, b.store.id, pb.id, { sku: "x-1", title: "x" });
    const s2 = await createNativeStore(db, a.ctx, { ...profile, name: "Second" });
    await createProduct(db, a.ctx, s2.id, { name: "Scarf", basePriceMinor: 1 });
  });
  it("cross-store same-tenant ids are not found", async () => {
    const a = await setup("cs");
    const s2 = await createNativeStore(db, a.ctx, { ...profile, name: "Second" });
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1 });
    const { variant } = await createVariant(db, a.ctx, a.store.id, p.id, { sku: "Q1", title: "x", initialStock: 3 });
    await expect(getProduct(db, a.ctx, s2.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(adjustStock(db, a.ctx, s2.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "not_found" });
    const c2 = await createCategory(db, a.ctx, s2.id, { name: "Other" });
    await expect(updateProduct(db, a.ctx, a.store.id, p.id, { categoryId: c2.id })).rejects.toMatchObject({ code: "validation" });
  });
  it("roles", async () => {
    const a = await setup("rl");
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1 });
    for (const role of ["staff", "analyst"] as const) {
      const c = { ...a.ctx, role };
      await expect(createProduct(db, c, a.store.id, { name: "Zed", basePriceMinor: 1 })).rejects.toThrow();
      await expect(archiveProduct(db, c, a.store.id, p.id)).rejects.toThrow();
      await expect(adjustStock(db, c, a.store.id, p.id, { delta: 1, reason: "restock" })).rejects.toThrow();
      await expect(listProducts(db, c, a.store.id)).resolves.toBeDefined();
    }
  });
  it("D1: adjust stock on a variant of an ARCHIVED product should be refused", async () => {
    const a = await setup("ar");
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1, status: "active" });
    const { variant } = await createVariant(db, a.ctx, a.store.id, p.id, { sku: "AR9", title: "x", initialStock: 3 });
    await archiveProduct(db, a.ctx, a.store.id, p.id);
    const r = await adjustStock(db, a.ctx, a.store.id, variant.id, { delta: 1, reason: "restock" }).catch((e) => e);
    expect(r instanceof Error).toBe(true);
  });
  it("D2: archived variant cannot be updated (e.g. turn on backorders / rename)", async () => {
    const a = await setup("av");
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1 });
    const { variant } = await createVariant(db, a.ctx, a.store.id, p.id, { sku: "AV9", title: "x" });
    await archiveVariant(db, a.ctx, a.store.id, variant.id);
    const r = await updateVariant(db, a.ctx, a.store.id, variant.id, { title: "renamed" }).catch((e) => e);
    expect(r instanceof Error).toBe(true);
  });
  it("D3: reason semantics: 'sold'/'damaged' with positive delta, 'restock' with negative", async () => {
    const a = await setup("rs");
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Scarf", basePriceMinor: 1 });
    const { variant } = await createVariant(db, a.ctx, a.store.id, p.id, { sku: "RS9", title: "x", initialStock: 5 });
    const r = await adjustStock(db, a.ctx, a.store.id, variant.id, { delta: 3, reason: "damaged" }).catch((e) => e);
    expect(r instanceof Error).toBe(true);
  });
  it("D5: update product slug to existing -> conflict; blank-name patch", async () => {
    const a = await setup("sl");
    await createProduct(db, a.ctx, a.store.id, { name: "One", basePriceMinor: 1 });
    const p2 = await createProduct(db, a.ctx, a.store.id, { name: "Two", basePriceMinor: 1 });
    await expect(updateProduct(db, a.ctx, a.store.id, p2.id, { slug: "one" })).rejects.toMatchObject({ code: "conflict" });
    await expect(updateProduct(db, a.ctx, a.store.id, p2.id, { name: "​​" })).rejects.toMatchObject({ code: "validation" });
  });
  it("concurrent same-name create: every call gets its own handle (same, same-2, ...) and none is a 500", async () => {
    const a = await setup("cs2");
    const r = await Promise.allSettled([1, 2, 3].map(() => createProduct(db, a.ctx, a.store.id, { name: "Same", basePriceMinor: 1 })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(3);
    const slugs = r.flatMap((x) => (x.status === "fulfilled" ? [x.value.slug] : []));
    expect(new Set(slugs).size).toBe(3);
    for (const x of r) if (x.status === "rejected") expect(x.reason.code).toBe("conflict");
  });
  it("concurrent create with the SAME typed handle: one wins, others conflict (no 500)", async () => {
    const a = await setup("cs3");
    const r = await Promise.allSettled([1, 2, 3].map((i) => createProduct(db, a.ctx, a.store.id, { name: `Typed ${i}`, slug: "typed-handle", basePriceMinor: 1 })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of r) if (x.status === "rejected") expect(x.reason.code).toBe("conflict");
  });
  it("listProducts limit 0/negative/NaN/huge", async () => {
    const a = await setup("lp");
    await createProduct(db, a.ctx, a.store.id, { name: "One", basePriceMinor: 1 });
    for (const limit of [0, -5, 1e9]) expect((await listProducts(db, a.ctx, a.store.id, { limit })).rows.length).toBeGreaterThanOrEqual(1);
    const r = await listProducts(db, a.ctx, a.store.id, { limit: NaN, offset: NaN }).catch((e) => e);
    expect(Array.isArray(r.rows)).toBe(true);
  });
  it("sequence: concurrent processDueRuns do not double send (single connection)", async () => {
    await processDueRuns(db, {});
    const s = new FakeMessageSender();
    await Promise.all([processDueRuns(db, { sender: s }), processDueRuns(db, { sender: s })]);
    expect(s.sent).toHaveLength(0);
  });
});
