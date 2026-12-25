import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { inventoryLevels, products, variants, type Store } from "@/server/db/schema";
import { LOW_STOCK_THRESHOLD } from "@/server/modules/storefront";
import type { QuickBuy } from "./parts";

const MAX_PRODUCTS = 96;
/** Beyond this many options the product page is the better place to choose. */
const MAX_OPTIONS = 12;

/**
 * What the "Add" button on a product card needs: the sellable options of each listed product. Read only, one
 * bounded query scoped by tenant AND store, with the same visibility rules as the product page (active product,
 * live option, price above zero). The cart and checkout price and check everything again on the server.
 */
export async function loadQuickBuy(db: Db, store: Pick<Store, "id" | "tenantId">, slugs: string[]): Promise<Record<string, QuickBuy>> {
  const wanted = [...new Set(slugs)].slice(0, MAX_PRODUCTS);
  if (wanted.length === 0) return {};
  const price = sql<number>`coalesce(${variants.priceOverrideMinor}, ${products.basePriceMinor})`;
  const rows = await db
    .select({
      slug: products.slug,
      id: variants.id,
      title: variants.title,
      price: price.mapWith(Number),
      trackStock: variants.trackStock,
      allowNegative: inventoryLevels.allowNegative,
      onHand: inventoryLevels.onHand,
    })
    .from(products)
    .innerJoin(variants, and(eq(variants.tenantId, products.tenantId), eq(variants.storeId, products.storeId), eq(variants.productId, products.id), isNull(variants.archivedAt), sql`${price} > 0`))
    .leftJoin(inventoryLevels, and(eq(inventoryLevels.variantId, variants.id), eq(inventoryLevels.tenantId, variants.tenantId), eq(inventoryLevels.storeId, variants.storeId)))
    .where(and(eq(products.tenantId, store.tenantId), eq(products.storeId, store.id), eq(products.status, "active"), inArray(products.slug, wanted)))
    .orderBy(asc(variants.createdAt), asc(variants.id))
    .limit(MAX_PRODUCTS * (MAX_OPTIONS + 4));

  const out: Record<string, QuickBuy> = {};
  for (const r of rows) {
    const unbounded = !r.trackStock || Boolean(r.allowNegative);
    const have = Math.max(r.onHand ?? 0, 0);
    const q = (out[r.slug] ??= { options: [], more: false });
    if (q.options.length >= MAX_OPTIONS) {
      q.more = true;
      continue;
    }
    q.options.push({ id: r.id, title: r.title, priceMinor: r.price, soldOut: !unbounded && have <= 0, ...(!unbounded && have > 0 && have <= LOW_STOCK_THRESHOLD ? { left: have } : {}) });
  }
  // If the row limit was reached the last products may be incomplete: send those shoppers to the product page.
  if (rows.length >= MAX_PRODUCTS * (MAX_OPTIONS + 4)) for (const q of Object.values(out)) q.more = true;
  return out;
}
