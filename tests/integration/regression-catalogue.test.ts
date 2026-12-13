import { beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { inventoryLevels } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { adjustStock, archiveVariant, createProduct, createVariant, getProduct, listProducts, updateProduct, updateVariant, createCategory, archiveCategory } from "@/server/modules/catalogue";
import { parseMajorToMinor } from "@/lib/money";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => { db = await freshDb(); });
const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup() { const ctx = await makeTenant(db, "zz"); const store = await createNativeStore(db, ctx, profile); return { ctx, store }; }

describe("catalogue", () => {
  it("C1: partial product update must not reset omitted fields (description/status)", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000, status: "active", description: "Long text" });
    const u = await updateProduct(db, ctx, store.id, p.id, { basePriceMinor: 2000 });
    expect(u.description).toBe("Long text");
    expect(u.status).toBe("active");
  });
  it("C2: restoring archived product keeps description", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000, status: "active", description: "Long text" });
    await updateProduct(db, ctx, store.id, p.id, { status: "archived" });
    const u = await updateProduct(db, ctx, store.id, p.id, { status: "draft" });
    expect(u.description).toBe("Long text");
  });
  it("C3: partial variant update must not reset trackStock/allowNegative/optionValues", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "A1", title: "x", optionValues: { Size: "M" }, trackStock: false, allowNegative: true });
    await updateVariant(db, ctx, store.id, variant.id, { title: "renamed" });
    const d = await getProduct(db, ctx, store.id, p.id);
    expect(d.variants[0]!.trackStock).toBe(false);
    expect(d.variants[0]!.allowNegative).toBe(true);
    expect(d.variants[0]!.optionValues).toEqual({ Size: "M" });
  });
  it("C4: money: '1,50' must not parse as 150.00", () => {
    expect(parseMajorToMinor("1,50", "INR")).toBeNull();
  });
  it("C5: stock overflow gives DomainError not raw pg error", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000 });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "OV1", title: "x", initialStock: 5 });
    await db.update(inventoryLevels).set({ onHand: 2147483000 }).where(eq(inventoryLevels.variantId, variant.id));
    const err = await adjustStock(db, ctx, store.id, variant.id, { delta: 1000, reason: "restock" }).catch((e) => e);
    expect(err?.name).toBe("DomainError");
  });
  it("C6: huge offset / bad category must not throw raw errors", async () => {
    const { ctx, store } = await setup();
    const a = await listProducts(db, ctx, store.id, { offset: 1e22 }).catch((e) => e);
    expect(Array.isArray(a.rows)).toBe(true);
  });
  it("C7: ids from the URL are validated strictly before reaching the service", async () => {
    const { isUuid } = await import("@/lib/ids");
    expect(isUuid("-".repeat(36))).toBe(false);
    expect(isUuid("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).toBe(false);
    expect(isUuid("3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60")).toBe(true);
  });
  it("C10: search with wildcard", async () => {
    const { ctx, store } = await setup();
    await createProduct(db, ctx, store.id, { name: "Scarf", basePriceMinor: 1000 });
    for (const q of ["%", "_", "\\", "'; drop table products;--"]) {
      const r = await listProducts(db, ctx, store.id, { q });
      expect(r.total).toBe(0);
    }
  });
  it("C11: unicode-only name", async () => {
    const { ctx, store } = await setup();
    const r = await createProduct(db, ctx, store.id, { name: "हिजाब", basePriceMinor: 1000 }).catch((e) => e);
    expect(r.id).toBeDefined();
  });
});

describe("catalogue patch and money regressions", () => {
  it("a one-field update leaves every other field alone (description, status, variant flags)", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "Keep me", description: "Nice cloth", status: "active", basePriceMinor: 1000 });
    const renamed = await updateProduct(db, ctx, store.id, p.id, { name: "Keep me too" });
    expect(renamed).toMatchObject({ description: "Nice cloth", status: "active", name: "Keep me too" });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "KP1", title: "M", trackStock: false, allowNegative: true, optionValues: { Size: "M" } });
    const v2 = await updateVariant(db, ctx, store.id, variant.id, { title: "Medium" });
    expect(v2).toMatchObject({ title: "Medium", trackStock: false, optionValues: { Size: "M" } });
  });
  it("money: ambiguous decimal commas are refused, real thousands separators accepted", () => {
    expect(parseMajorToMinor("1,50", "INR")).toBeNull();
    expect(parseMajorToMinor("199,50", "INR")).toBeNull();
    expect(parseMajorToMinor("1,299", "INR")).toBe(129900);
    expect(parseMajorToMinor("1,299.50", "INR")).toBe(129950);
  });
  it("non-Latin names get a generated handle instead of being blocked", async () => {
    const { ctx, store } = await setup();
    const p = await createProduct(db, ctx, store.id, { name: "हिजाब", basePriceMinor: 1000 });
    expect(p.slug).toMatch(/^item-[0-9a-f]{6}$/);
  });
});
