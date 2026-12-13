/**
 * Opt-in: proves checkout under REAL concurrent connections (PGlite serialises queries, so it cannot
 * race). Use a throwaway database; it is migrated and written to.
 *   TEST_DATABASE_URL=postgres://user:pw@host:5432/emptydb npx vitest run tests/integration/orders-postgres.test.ts
 * Skipped when TEST_DATABASE_URL is not set.
 */
import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createDb } from "@/server/db/factory";
import { inventoryLevels, orders, stockMovements, stores } from "@/server/db/schema";
import { createProduct, createVariant } from "@/server/modules/catalogue";
import { CartNotOrderableError } from "@/server/modules/order-quote";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { cancelOrder, placeOrder } from "@/server/modules/orders";
import { createNativeStore } from "@/server/modules/stores";
import { makeTenant } from "../helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("checkout on real Postgres", () => {
  it("parallel connections cannot oversell, numbers stay unique, cancel restocks once", async () => {
    const db = await createDb({ databaseUrl: url });
    const ctx = await makeTenant(db, "pgord");
    const store = await createNativeStore(db, ctx, { name: "PG Shop", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
    await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
    await updateCommerceSettings(db, ctx, store.id, { codEnabled: true });
    const p = await createProduct(db, ctx, store.id, { name: "Last Unit", basePriceMinor: 1000, status: "active" });
    const { variant } = await createVariant(db, ctx, store.id, p.id, { sku: "PG-1", title: "Default", initialStock: 3 });
    const mk = (i: number) => ({
      storeId: store.id,
      idempotencyKey: `pg-key-${Date.now()}-${i}`,
      lines: [{ variantId: variant.id, quantity: 1 }],
      customer: { name: "Buyer", email: `b${i}@example.test` },
      shippingAddress: { line1: "1 Test Road", city: "Pune", postalCode: "411001", country: "IN" },
      paymentMethod: "cod" as const,
    });
    const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => placeOrder(db, mk(i))));
    const won = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>> => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(won).toHaveLength(3);
    expect(lost.every((l) => l.reason instanceof CartNotOrderableError)).toBe(true);
    const [lvl] = await db.select().from(inventoryLevels).where(eq(inventoryLevels.variantId, variant.id));
    expect(lvl!.onHand).toBe(0);
    const nums = (await db.select({ n: orders.orderNumber }).from(orders).where(eq(orders.storeId, store.id))).map((r) => r.n).sort();
    expect(nums).toEqual([1001, 1002, 1003]);

    // Same key from many connections at once -> one order.
    const same = mk(99);
    const again = await Promise.allSettled(Array.from({ length: 6 }, () => placeOrder(db, same)));
    expect(again.every((r) => r.status === "rejected" && r.reason instanceof CartNotOrderableError)).toBe(true); // sold out now

    // Concurrent cancels restock exactly once.
    const target = won[0]!.value.order;
    await Promise.all(Array.from({ length: 6 }, () => cancelOrder(db, ctx, store.id, target.id)));
    const [after] = await db.select().from(inventoryLevels).where(eq(inventoryLevels.variantId, variant.id));
    expect(after!.onHand).toBe(1);
    const back = await db.select().from(stockMovements).where(and(eq(stockMovements.variantId, variant.id), eq(stockMovements.reason, "returned")));
    expect(back).toHaveLength(1);

    // Same key, enough stock now: exactly one order from parallel connections.
    const fresh = mk(100);
    const rs = await Promise.all(Array.from({ length: 6 }, () => placeOrder(db, fresh)));
    expect(new Set(rs.map((r) => r.order.id)).size).toBe(1);
  }, 120_000);
});
