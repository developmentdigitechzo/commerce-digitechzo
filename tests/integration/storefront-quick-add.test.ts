import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/factory";
import { loadQuickBuy } from "@/components/storefront/quick";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { createNativeStore } from "@/server/modules/stores";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Wear", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };

async function shop(label: string) {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  const add = async (name: string, status: "active" | "draft", variants: { title: string; stock: number; price?: number }[]) => {
    const p = await createProduct(db, ctx, store.id, { name, basePriceMinor: 49900, status });
    for (const [i, v] of variants.entries()) await createVariant(db, ctx, store.id, p.id, { sku: `${label}-${p.slug}-${i}`, title: v.title, initialStock: v.stock, trackStock: true, optionValues: {}, priceOverrideMinor: v.price ?? null });
    return p;
  };
  return { store, add };
}

describe("options behind the Add button on product cards", () => {
  it("lists each option with its own price, sold-out state and only small stock numbers", async () => {
    const { store, add } = await shop("qb");
    await add("Oxford Shirt", "active", [{ title: "S", stock: 50 }, { title: "M", stock: 2, price: 59900 }, { title: "L", stock: 0 }]);
    const q = (await loadQuickBuy(db, store, ["oxford-shirt"]))["oxford-shirt"]!;
    const byTitle = Object.fromEntries(q.options.map((o) => [o.title, o]));
    expect(q.more).toBe(false);
    expect(byTitle.S).toMatchObject({ priceMinor: 49900, soldOut: false });
    expect(byTitle.S).not.toHaveProperty("left"); // the size of a healthy stock is the merchant's business
    expect(byTitle.M).toMatchObject({ priceMinor: 59900, soldOut: false, left: 2 });
    expect(byTitle.L).toMatchObject({ soldOut: true });
  });

  it("never offers a draft product and sends products with very many options to their own page", async () => {
    const { store, add } = await shop("qd");
    await add("Hidden Thing", "draft", [{ title: "Default", stock: 5 }]);
    await add("Yarn", "active", Array.from({ length: 14 }, (_, i) => ({ title: `Shade ${i}`, stock: 9 })));
    const q = await loadQuickBuy(db, store, ["hidden-thing", "yarn", "missing"]);
    expect(Object.keys(q)).toEqual(["yarn"]);
    expect(q.yarn!.more).toBe(true);
    expect(await loadQuickBuy(db, store, [])).toEqual({});
  });

  it("does not see another tenant's product, not even with a mixed-up store and tenant", async () => {
    const a = await shop("qa");
    const b = await shop("qz");
    await a.add("Secret Scarf", "active", [{ title: "Default", stock: 5 }]);
    expect(await loadQuickBuy(db, b.store, ["secret-scarf"])).toEqual({});
    expect(await loadQuickBuy(db, { id: a.store.id, tenantId: b.store.tenantId }, ["secret-scarf"])).toEqual({});
  });
});
