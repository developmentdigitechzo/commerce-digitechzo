/**
 * Seeds ONE synthetic demo merchant + store through the real modules (same rules as the UI).
 * Synthetic data only: no real people, brands or photos. Idempotent per email: refuses to run twice.
 *
 *   DATABASE_URL=postgres://... DEMO_EMAIL=demo@example.test DEMO_PASSWORD='...' npx tsx scripts/seed-demo.ts
 *
 * If DEMO_PASSWORD is empty a random one is generated and printed ONCE. Never commit it.
 */
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { createDb } from "../src/server/db/factory";
import { storePages } from "../src/server/db/schema";
import { resolveSession, signUp } from "../src/server/modules/accounts";
import { createCategory, createProduct, createVariant } from "../src/server/modules/catalogue";
import { confirmShippingTaxReview } from "../src/server/modules/commerce-review";
import { updateCommerceSettings } from "../src/server/modules/order-settings";
import { updateStorePage } from "../src/server/modules/storefront-admin";
import { createNativeStore, getStore, publishStore } from "../src/server/modules/stores";

const PRODUCTS = [
  { name: "Linen Kurta", price: 129900, sizes: ["S", "M", "L"], category: "Kurtas" },
  { name: "Cotton Scarf", price: 49900, sizes: ["One size"], category: "Accessories" },
  { name: "Everyday Tee", price: 59900, sizes: ["S", "M", "L", "XL"], category: "Tops" },
];

async function main() {
  const email = process.env.DEMO_EMAIL?.trim() || "demo@example.test";
  const password = process.env.DEMO_PASSWORD || randomBytes(9).toString("base64url");
  const db = await createDb(process.env.DATABASE_URL ? { databaseUrl: process.env.DATABASE_URL, migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined } : { pgliteDir: process.env.PGLITE_DIR || "memory://" });

  const s = await signUp(db, { name: "Demo Merchant", email, password, organizationName: "Demo Apparel Co" });
  const info = await resolveSession(db, s.token);
  if (!info?.context) throw new Error("Could not resolve the demo session.");
  const ctx = info.context;

  const store = await createNativeStore(db, ctx, { name: "Demo Apparel", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false });
  await confirmShippingTaxReview(db, ctx, store.id);

  const cats = new Map<string, string>();
  for (const name of new Set(PRODUCTS.map((p) => p.category))) cats.set(name, (await createCategory(db, ctx, store.id, { name })).id);
  let sku = 0;
  for (const p of PRODUCTS) {
    const product = await createProduct(db, ctx, store.id, { name: p.name, basePriceMinor: p.price, status: "active", categoryId: cats.get(p.category) });
    for (const size of p.sizes) {
      await createVariant(db, ctx, store.id, product.id, { sku: `DEMO-${++sku}`, title: size, optionValues: { size }, initialStock: 25 });
    }
  }
  // Policy pages need the merchant's OWN wording; these are clearly-marked demo placeholders, not legal text.
  const pages = await db.select().from(storePages).where(and(eq(storePages.tenantId, ctx.tenantId), eq(storePages.storeId, store.id)));
  for (const slug of ["returns", "privacy", "terms"]) {
    const pg = pages.find((x) => x.slug === slug);
    if (pg) await updateStorePage(db, ctx, store.id, pg.id, { title: pg.title, body: "Demo store placeholder. Not legal text.", published: true });
  }
  const published = await publishStore(db, ctx, store.id);
  const slug = (await getStore(db, ctx, store.id)).slug;
  console.log(JSON.stringify({ store: published.status, path: `/s/${slug}`, email, password: process.env.DEMO_PASSWORD ? "(as provided)" : password }, null, 2));
  process.exit(0);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
