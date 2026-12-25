import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, inventoryLevels, stockMovements } from "@/server/db/schema";
import { connectCustomStore } from "@/server/modules/integrations";
import { createNativeStore, getStore, hasSellableProduct, nativeStoreChecklist, publishBlockers } from "@/server/modules/stores";
import {
  adjustStock,
  archiveCategory,
  archiveProduct,
  archiveVariant,
  createCategory,
  createProduct,
  createVariant,
  getProduct,
  listCategories,
  listProducts,
  listStockMovements,
  updateProduct,
  updateVariant,
} from "@/server/modules/catalogue";
import { formatMinor, minorToMajorString, parseMajorToMinor } from "@/lib/money";
import type { Role } from "@/server/db/schema";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };

async function setup(label = "cat") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  return { ctx, store };
}
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });

async function productWithVariant(ctx: Awaited<ReturnType<typeof setup>>["ctx"], storeId: string, sku: string, stock = 0) {
  const p = await createProduct(db, ctx, storeId, { name: `Scarf ${sku}`, basePriceMinor: 49900, status: "active" });
  const { variant } = await createVariant(db, ctx, storeId, p.id, { sku, title: "Default", initialStock: stock });
  return { p, variant };
}

describe("money", () => {
  it("parses decimals without floats and rejects bad input", () => {
    expect(parseMajorToMinor("199.50", "INR")).toBe(19950);
    expect(parseMajorToMinor("0.1", "INR")).toBe(10);
    expect(parseMajorToMinor("1,299", "INR")).toBe(129900);
    expect(parseMajorToMinor("500", "JPY")).toBe(500);
    expect(parseMajorToMinor("5.5", "JPY")).toBeNull();
    expect(parseMajorToMinor("1.234", "INR")).toBeNull();
    expect(parseMajorToMinor("-3", "INR")).toBeNull();
    expect(parseMajorToMinor("abc", "INR")).toBeNull();
    expect(parseMajorToMinor("99999999999", "INR")).toBeNull();
    expect(minorToMajorString(19950, "INR")).toBe("199.50");
    expect(minorToMajorString(5, "INR")).toBe("0.05");
    expect(formatMinor(19950, "USD")).toBe("$199.50");
  });
});

describe("catalogue products", () => {
  it("creates products in the store currency with integer minor units and rejects non-integers", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Handloom Scarf", basePriceMinor: 49900 });
    expect(p.currency).toBe("INR");
    expect(p.status).toBe("draft");
    expect(p.slug).toBe("handloom-scarf");
    expect(Number.isInteger(p.basePriceMinor)).toBe(true);
    await expect(createProduct(db, ctx, store.id, { name: "Bad Price", basePriceMinor: 10.5 })).rejects.toMatchObject({ code: "validation" });
    await expect(createProduct(db, ctx, store.id, { name: "Neg Price", basePriceMinor: -1 })).rejects.toMatchObject({ code: "validation" });
    await expect(createProduct(db, ctx, store.id, { name: "Huge", basePriceMinor: 3_000_000_000 })).rejects.toMatchObject({ code: "validation" });
    await expect(createProduct(db, ctx, store.id, { name: "x", basePriceMinor: 100 })).rejects.toMatchObject({ code: "validation" });
  });

  it("slug conflicts are per store, not global", async () => {
    const a = await setup("slugA");
    const b = await setup("slugB");
    await createProduct(db, a.ctx, a.store.id, { name: "Mug", basePriceMinor: 100 });
    // A handle derived from the name is made unique (mug-2); one the merchant typed is a conflict.
    const again = await createProduct(db, a.ctx, a.store.id, { name: "Mug", basePriceMinor: 100 });
    expect(again.slug).toBe("mug-2");
    await expect(createProduct(db, a.ctx, a.store.id, { name: "Cup", slug: "mug", basePriceMinor: 100 })).rejects.toMatchObject({
      code: "conflict",
      fieldErrors: { slug: expect.any(String) },
    });
    // The same handle in another tenant's store is fine.
    await expect(createProduct(db, b.ctx, b.store.id, { name: "Mug", basePriceMinor: 100 })).resolves.toBeTruthy();
    // Another store in the same tenant is also independent.
    const second = await createNativeStore(db, a.ctx, { ...profile, name: "Second" });
    await expect(createProduct(db, a.ctx, second.id, { name: "Mug", basePriceMinor: 100 })).resolves.toBeTruthy();
  });

  it("duplicate SKU conflicts within a store (case-insensitive via normalisation)", async () => {
    const { ctx, store } = await setup();
    const { p } = await productWithVariant(ctx, store.id, "DUP-1");
    await expect(createVariant(db, ctx, store.id, p.id, { sku: "dup-1", title: "Again" })).rejects.toMatchObject({
      code: "conflict",
      fieldErrors: { sku: expect.any(String) },
    });
    const other = await createProduct(db, ctx, store.id, { name: "Other", basePriceMinor: 1 });
    await expect(createVariant(db, ctx, store.id, other.id, { sku: "DUP-1", title: "x" })).rejects.toMatchObject({ code: "conflict" });
    // Failed insert left no partial rows.
    const { variants: vs } = await getProduct(db, ctx, store.id, other.id);
    expect(vs).toHaveLength(0);
  });

  it("archived products are hidden by default and shown with the archived/all filter", async () => {
    const { ctx, store } = await setup();
    const keep = await createProduct(db, ctx, store.id, { name: "Keeper", basePriceMinor: 100, status: "active" });
    const gone = await createProduct(db, ctx, store.id, { name: "Retired", basePriceMinor: 100 });
    await archiveProduct(db, ctx, store.id, gone.id);
    expect((await listProducts(db, ctx, store.id)).rows.map((r) => r.id)).toEqual([keep.id]);
    expect((await listProducts(db, ctx, store.id, { status: "archived" })).rows.map((r) => r.id)).toEqual([gone.id]);
    expect((await listProducts(db, ctx, store.id, { status: "all" })).total).toBe(2);
    // Idempotent archive.
    await expect(archiveProduct(db, ctx, store.id, gone.id)).resolves.toMatchObject({ status: "archived" });
    // Cannot add variants to an archived product.
    await expect(createVariant(db, ctx, store.id, gone.id, { sku: "ARCH-1", title: "x" })).rejects.toMatchObject({ code: "validation" });
  });

  it("search matches name, handle and SKU, treats % and _ literally, and filters by status", async () => {
    const { ctx, store } = await setup();
    const a = await createProduct(db, ctx, store.id, { name: "Cotton Scarf", basePriceMinor: 100, status: "active" });
    await createVariant(db, ctx, store.id, a.id, { sku: "COT-RED", title: "Red" });
    await createProduct(db, ctx, store.id, { name: "Silk Tie", basePriceMinor: 100 });
    expect((await listProducts(db, ctx, store.id, { q: "cotton" })).rows).toHaveLength(1);
    expect((await listProducts(db, ctx, store.id, { q: "cot-red" })).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await listProducts(db, ctx, store.id, { q: "silk-tie" })).rows).toHaveLength(1);
    expect((await listProducts(db, ctx, store.id, { q: "%" })).rows).toHaveLength(0);
    expect((await listProducts(db, ctx, store.id, { q: "_" })).rows).toHaveLength(0);
    expect((await listProducts(db, ctx, store.id, { status: "active" })).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await listProducts(db, ctx, store.id, { status: "draft" })).rows).toHaveLength(1);
  });

  it("list aggregates variant count and stock for active tracked variants", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Agg", basePriceMinor: 100 });
    await createVariant(db, ctx, store.id, p.id, { sku: "AGG-1", title: "A", initialStock: 4 });
    await createVariant(db, ctx, store.id, p.id, { sku: "AGG-2", title: "B", initialStock: 6 });
    const { variant: untracked } = await createVariant(db, ctx, store.id, p.id, { sku: "AGG-3", title: "C", trackStock: false });
    const row = (await listProducts(db, ctx, store.id)).rows[0]!;
    expect(row.variantCount).toBe(3);
    expect(row.stockOnHand).toBe(10);
    await archiveVariant(db, ctx, store.id, untracked.id);
    expect((await listProducts(db, ctx, store.id)).rows[0]!.variantCount).toBe(2);
  });

  it("updates products with audit and rejects foreign categories", async () => {
    const a = await setup("updA");
    const b = await setup("updB");
    const cat = await createCategory(db, a.ctx, a.store.id, { name: "Scarves" });
    const foreignCat = await createCategory(db, b.ctx, b.store.id, { name: "Scarves" });
    const p = await createProduct(db, a.ctx, a.store.id, { name: "Upd", basePriceMinor: 100, categoryId: cat.id });
    const up = await updateProduct(db, a.ctx, a.store.id, p.id, { basePriceMinor: 250, status: "active" });
    expect(up).toMatchObject({ basePriceMinor: 250, status: "active", categoryId: cat.id });
    await expect(updateProduct(db, a.ctx, a.store.id, p.id, { categoryId: foreignCat.id })).rejects.toMatchObject({ code: "validation" });
    await expect(createProduct(db, a.ctx, a.store.id, { name: "Fc", basePriceMinor: 1, categoryId: foreignCat.id })).rejects.toMatchObject({ code: "validation" });
    const logs = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, a.ctx.tenantId), eq(auditLogs.targetId, p.id)));
    expect(logs.map((l) => l.action).sort()).toEqual(["product.created", "product.updated"]);
  });

  it("categories: unique handle per store, archived ones are hidden", async () => {
    const { ctx, store } = await setup();
    const c = await createCategory(db, ctx, store.id, { name: "Home Decor" });
    expect(c.slug).toBe("home-decor");
    await expect(createCategory(db, ctx, store.id, { name: "Home Decor" })).rejects.toMatchObject({ code: "conflict" });
    // The default store template provisions 3 neutral categories (New arrivals, Featured, Sale).
    const DEFAULTS = 3;
    expect(await listCategories(db, ctx, store.id)).toHaveLength(DEFAULTS + 1);
    await archiveCategory(db, ctx, store.id, c.id);
    expect(await listCategories(db, ctx, store.id)).toHaveLength(DEFAULTS);
    expect(await listCategories(db, ctx, store.id, { includeArchived: true })).toHaveLength(DEFAULTS + 1);
    await expect(createProduct(db, ctx, store.id, { name: "In archived", basePriceMinor: 1, categoryId: c.id })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("catalogue tenant isolation", () => {
  it("foreign tenant ids behave exactly like missing ones", async () => {
    const a = await setup("isoA");
    const b = await setup("isoB");
    const { p, variant } = await productWithVariant(a.ctx, a.store.id, "ISO-1", 5);
    const cat = await createCategory(db, a.ctx, a.store.id, { name: "Private" });

    // B is in another tenant: A's store id is not found at all.
    await expect(listProducts(db, b.ctx, a.store.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(createProduct(db, b.ctx, a.store.id, { name: "Intruder", basePriceMinor: 1 })).rejects.toMatchObject({ code: "not_found" });
    await expect(getProduct(db, b.ctx, a.store.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(adjustStock(db, b.ctx, a.store.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "not_found" });

    // B's own store with A's product/variant/category ids: also not found, never leaked.
    await expect(getProduct(db, b.ctx, b.store.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateProduct(db, b.ctx, b.store.id, p.id, { name: "Hacked" })).rejects.toMatchObject({ code: "not_found" });
    await expect(archiveProduct(db, b.ctx, b.store.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(createVariant(db, b.ctx, b.store.id, p.id, { sku: "X-1", title: "x" })).rejects.toMatchObject({ code: "not_found" });
    await expect(updateVariant(db, b.ctx, b.store.id, variant.id, { title: "Hacked" })).rejects.toMatchObject({ code: "not_found" });
    await expect(archiveVariant(db, b.ctx, b.store.id, variant.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(adjustStock(db, b.ctx, b.store.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "not_found" });
    await expect(listStockMovements(db, b.ctx, b.store.id, variant.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(createProduct(db, b.ctx, b.store.id, { name: "Cat steal", basePriceMinor: 1, categoryId: cat.id })).rejects.toMatchObject({ code: "validation" });
    await expect(getProduct(db, b.ctx, b.store.id, "not-a-uuid")).rejects.toMatchObject({ code: "not_found" });

    // Same-tenant, different store: also isolated.
    const sibling = await createNativeStore(db, a.ctx, { ...profile, name: "Sibling" });
    await expect(getProduct(db, a.ctx, sibling.id, p.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(adjustStock(db, a.ctx, sibling.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "not_found" });

    // Nothing changed for A.
    expect((await getProduct(db, a.ctx, a.store.id, p.id)).variants[0]!.onHand).toBe(5);
    expect((await listProducts(db, b.ctx, b.store.id)).rows).toHaveLength(0);
  });

  it("the database itself rejects cross-tenant references (composite FKs)", async () => {
    const a = await setup("fkA");
    const b = await setup("fkB");
    const { p } = await productWithVariant(a.ctx, a.store.id, "FK-1");
    await expect(
      db.execute(sql`insert into variants (tenant_id, store_id, product_id, sku, title) values (${b.ctx.tenantId}, ${b.store.id}, ${p.id}, 'FK-X', 'x')`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`insert into products (tenant_id, store_id, name, slug, base_price_minor, currency) values (${b.ctx.tenantId}, ${a.store.id}, 'x', 'x', 1, 'INR')`),
    ).rejects.toThrow();
  });

  it("connected stores are not catalogue-managed", async () => {
    const ctx = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, ctx, { name: "Ext", websiteUrl: "https://ext.example.com" });
    await expect(listProducts(db, ctx, store.id)).rejects.toMatchObject({ code: "validation" });
    await expect(createProduct(db, ctx, store.id, { name: "Nope", basePriceMinor: 1 })).rejects.toMatchObject({
      code: "validation",
      message: expect.stringContaining("connected"),
    });
  });
});

describe("catalogue permissions", () => {
  it("owner/admin/manager write; staff/analyst read only; all enforced server-side", async () => {
    const { ctx, store } = await setup("perm");
    const { p, variant } = await productWithVariant(ctx, store.id, "PERM-1", 3);
    for (const role of ["owner", "admin", "manager"] as const) {
      const c = asRole(ctx, role);
      await expect(createProduct(db, c, store.id, { name: `By ${role}`, basePriceMinor: 100 })).resolves.toBeTruthy();
      await expect(adjustStock(db, c, store.id, variant.id, { delta: 1, reason: "restock" })).resolves.toBeTruthy();
    }
    for (const role of ["staff", "analyst"] as const) {
      const c = asRole(ctx, role);
      await expect(listProducts(db, c, store.id)).resolves.toBeTruthy();
      await expect(getProduct(db, c, store.id, p.id)).resolves.toBeTruthy();
      await expect(listStockMovements(db, c, store.id, variant.id)).resolves.toBeTruthy();
      const denied = { code: "forbidden" };
      await expect(createProduct(db, c, store.id, { name: "Nope", basePriceMinor: 1 })).rejects.toMatchObject(denied);
      await expect(updateProduct(db, c, store.id, p.id, { name: "Nope" })).rejects.toMatchObject(denied);
      await expect(archiveProduct(db, c, store.id, p.id)).rejects.toMatchObject(denied);
      await expect(createVariant(db, c, store.id, p.id, { sku: "NO-1", title: "x" })).rejects.toMatchObject(denied);
      await expect(updateVariant(db, c, store.id, variant.id, { title: "x" })).rejects.toMatchObject(denied);
      await expect(archiveVariant(db, c, store.id, variant.id)).rejects.toMatchObject(denied);
      await expect(createCategory(db, c, store.id, { name: "Nope" })).rejects.toMatchObject(denied);
      await expect(adjustStock(db, c, store.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject(denied);
    }
  });
});

describe("inventory", () => {
  it("records opening stock and adjustments in an append-only ledger with actor + reason + audit", async () => {
    const { ctx, store } = await setup("inv");
    const { variant } = await productWithVariant(ctx, store.id, "INV-1", 10);
    const r1 = await adjustStock(db, ctx, store.id, variant.id, { delta: -4, reason: "damaged", note: "Water damage" });
    expect(r1.onHand).toBe(6);
    const r2 = await adjustStock(db, ctx, store.id, variant.id, { delta: 20, reason: "restock" });
    expect(r2.onHand).toBe(26);
    const moves = await listStockMovements(db, ctx, store.id, variant.id);
    expect(moves).toHaveLength(3);
    expect(moves.map((m) => m.reason).sort()).toEqual(["damaged", "initial", "restock"]);
    expect(moves.every((m) => m.actorType === "user" && m.actorId === ctx.userId)).toBe(true);
    expect(moves.find((m) => m.reason === "damaged")).toMatchObject({ delta: -4, onHandAfter: 6, note: "Water damage" });
    const audits = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, ctx.tenantId), eq(auditLogs.action, "inventory.adjusted")));
    expect(audits).toHaveLength(2);
  });

  it("never goes negative by default; rejected adjustments leave no ledger row", async () => {
    const { ctx, store } = await setup("neg");
    const { variant } = await productWithVariant(ctx, store.id, "NEG-1", 2);
    await expect(adjustStock(db, ctx, store.id, variant.id, { delta: -3, reason: "correction" })).rejects.toMatchObject({ code: "conflict" });
    expect(await listStockMovements(db, ctx, store.id, variant.id)).toHaveLength(1);
    await expect(adjustStock(db, ctx, store.id, variant.id, { delta: 0, reason: "correction" })).rejects.toMatchObject({ code: "validation" });
    await expect(adjustStock(db, ctx, store.id, variant.id, { delta: 1.5, reason: "correction" })).rejects.toMatchObject({ code: "validation" });
    // The DB itself refuses negative on-hand when negative stock is not allowed.
    await expect(
      db.update(inventoryLevels).set({ onHand: -1 }).where(eq(inventoryLevels.variantId, variant.id)),
    ).rejects.toThrow();
  });

  it("allows negative stock only when explicitly enabled", async () => {
    const { ctx, store } = await setup("backorder");
    const p = await createProduct(db, ctx, store.id, { name: "Backorder", basePriceMinor: 100 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "BO-1", title: "x", allowNegative: true });
    const r = await adjustStock(db, ctx, store.id, variant.id, { delta: -3, reason: "correction" });
    expect(r.onHand).toBe(-3);
    // Turning backorders off while negative is refused.
    await expect(updateVariant(db, ctx, store.id, variant.id, { allowNegative: false })).rejects.toMatchObject({ code: "validation" });
    await adjustStock(db, ctx, store.id, variant.id, { delta: 5, reason: "restock" });
    await expect(updateVariant(db, ctx, store.id, variant.id, { allowNegative: false })).resolves.toBeTruthy();
    await expect(adjustStock(db, ctx, store.id, variant.id, { delta: -3, reason: "correction" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("concurrent adjustments never oversell and the ledger sums match on-hand", async () => {
    const { ctx, store } = await setup("conc");
    const { variant } = await productWithVariant(ctx, store.id, "CONC-1", 10);
    const attempts = Array.from({ length: 25 }, (_, i) =>
      adjustStock(db, ctx, store.id, variant.id, { delta: i % 5 === 0 ? 3 : -2, reason: "correction" }).then(
        () => "ok" as const,
        (e: { code?: string }) => e.code ?? "error",
      ),
    );
    const results = await Promise.all(attempts);
    expect(results.every((r) => r === "ok" || r === "conflict")).toBe(true);
    const [lvl] = await db.select().from(inventoryLevels).where(eq(inventoryLevels.variantId, variant.id));
    expect(lvl!.onHand).toBeGreaterThanOrEqual(0);
    const moves = await db.select().from(stockMovements).where(eq(stockMovements.variantId, variant.id));
    expect(moves.reduce((s, m) => s + m.delta, 0)).toBe(lvl!.onHand);
    expect(moves.length).toBe(1 + results.filter((r) => r === "ok").length);
    expect(Math.min(...moves.map((m) => m.onHandAfter))).toBeGreaterThanOrEqual(0);

    // Drain: many concurrent removals of 1 from a stock of 5 -> exactly 5 succeed.
    const { variant: v2 } = await productWithVariant(ctx, store.id, "CONC-2", 5);
    const drain = await Promise.all(
      Array.from({ length: 12 }, () =>
        adjustStock(db, ctx, store.id, v2.id, { delta: -1, reason: "sold" }).then(() => 1, () => 0),
      ),
    );
    expect(drain.reduce((a: number, b: number) => a + b, 0)).toBe(5);
    const [l2] = await db.select().from(inventoryLevels).where(eq(inventoryLevels.variantId, v2.id));
    expect(l2!.onHand).toBe(0);
  });

  it("rejects stock changes for untracked or archived variants", async () => {
    const { ctx, store } = await setup("untr");
    const p = await createProduct(db, ctx, store.id, { name: "Untracked", basePriceMinor: 100 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "UT-1", title: "x", trackStock: false });
    await expect(adjustStock(db, ctx, store.id, variant.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "validation" });
    await expect(createVariant(db, ctx, store.id, p.id, { sku: "UT-2", title: "x", trackStock: false, initialStock: 5 })).rejects.toMatchObject({ code: "validation" });
    const { variant: v2 } = await createVariant(db, ctx, store.id, p.id, { sku: "UT-3", title: "x" });
    await archiveVariant(db, ctx, store.id, v2.id);
    await expect(adjustStock(db, ctx, store.id, v2.id, { delta: 1, reason: "restock" })).rejects.toMatchObject({ code: "validation" });
  });

  it("variant prices are integer minor units with override validation", async () => {
    const { ctx, store } = await setup("vprice");
    const p = await createProduct(db, ctx, store.id, { name: "VP", basePriceMinor: 1000 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "VP-1", title: "x", priceOverrideMinor: 1250, optionValues: { Size: "M" } });
    expect(variant.priceOverrideMinor).toBe(1250);
    expect(variant.optionValues).toEqual({ Size: "M" });
    await expect(createVariant(db, ctx, store.id, p.id, { sku: "VP-2", title: "x", priceOverrideMinor: 12.5 })).rejects.toMatchObject({ code: "validation" });
    await expect(createVariant(db, ctx, store.id, p.id, { sku: "bad sku!", title: "x" })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("native store checklist", () => {
  it("catalog completes only with an ACTIVE product with a price; publish stays blocked by other steps", async () => {
    const { ctx, store } = await setup("chk");
    const state = async () => {
      const s = await getStore(db, ctx, store.id);
      const ready = await hasSellableProduct(db, ctx.tenantId, store.id);
      return nativeStoreChecklist(s, ready).find((i) => i.key === "catalog")!.state;
    };
    expect(await state()).toBe("not_started");
    const draft = await createProduct(db, ctx, store.id, { name: "Draft only", basePriceMinor: 500 });
    expect(await state()).toBe("not_started");
    const free = await createProduct(db, ctx, store.id, { name: "Zero price", basePriceMinor: 0, status: "active" });
    expect(await state()).toBe("not_started");
    await updateProduct(db, ctx, store.id, draft.id, { status: "active" });
    expect(await state()).toBe("complete");
    await archiveProduct(db, ctx, store.id, draft.id);
    expect(await state()).toBe("not_started");
    await archiveProduct(db, ctx, store.id, free.id);

    // Another tenant's active product never counts.
    const other = await setup("chk2");
    await createProduct(db, other.ctx, other.store.id, { name: "Theirs", basePriceMinor: 500, status: "active" });
    expect(await state()).toBe("not_started");

    // Payments/shipping/policies remain unavailable even with a complete catalogue.
    const s = await getStore(db, other.ctx, other.store.id);
    const keys = publishBlockers(s, true).map((b) => b.key);
    expect(keys).toEqual(["payments", "shipping_tax", "policies"]);
  });
});
