import { beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { cut } from "@/lib/cut";
import { categories, emailOutbox, mediaAssets, mediaRenditions, productMedia, productStudioDrafts, products, stores } from "@/server/db/schema";
import { archiveCategory, archiveVariant, createCategory, createProduct, createVariant, getProduct, restoreVariant, updateCategory, updateProduct, updateVariant } from "@/server/modules/catalogue";
import { claimGuestOrders, getBuyerOrder, requestBuyerReturn } from "@/server/modules/buyer-account";
import { BUYER_RESET_MAX_PER_HOUR, buyerSignUp, buyerTokenUsable, buyerVerifyEmail, requestBuyerPasswordReset, resolveBuyerSession } from "@/server/modules/buyer-auth";
import { emailTemplates } from "@/server/email/templates";
import { publicImagesByProduct } from "@/server/modules/media";
import { addOrderNote, listOrderNotes } from "@/server/modules/order-notes";
import { quoteCart } from "@/server/modules/order-quote";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, createManualOrder, placeOrder } from "@/server/modules/orders";
import { completeStudioDraft } from "@/server/modules/product-studio";
import { createRedirect, redirectNotes } from "@/server/modules/seo";
import { createShippingRate, createShippingZone } from "@/server/modules/shipping";
import { createNativeStore } from "@/server/modules/stores";
import { freshDb, makeTenant } from "../helpers";

/** Regressions for the second full bug hunt. Synthetic data only. */
let db: Db;
beforeAll(async () => {
  db = await freshDb();
});
let n = 0;
const PW = "correct-horse-battery";
const BASE = "http://shop.example.test";
const address = { line1: "12 Test Street", city: "Chennai", state: "TN", stateCode: "TN", postalCode: "600001", country: "IN" };

async function shop(settings: Record<string, unknown> = {}) {
  const ctx = await makeTenant(db, "h2");
  const store = await createNativeStore(db, ctx, { name: "Hunt Two", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  await updateCommerceSettings(db, ctx, store.id, { codEnabled: true, onlinePaymentEnabled: false, ...settings });
  const product = await createProduct(db, ctx, store.id, { name: "Kurta", basePriceMinor: 100_000, status: "active" });
  const { variant } = await createVariant(db, ctx, store.id, product.id, { sku: `H2-${++n}`, title: "M", optionValues: { Size: "M" }, initialStock: 10 });
  return { ctx, store: { ...store, status: "active" as const }, product, variant };
}
type S = Awaited<ReturnType<typeof shop>>;
const order = (s: S, over: Record<string, unknown> = {}) => ({
  storeId: s.store.id,
  idempotencyKey: `h2-${++n}-${Math.random().toString(36).slice(2, 10)}`,
  lines: [{ variantId: s.variant.id, quantity: 1 }],
  customer: { name: "Asha Buyer", email: `h2-${n}@example.test`, marketingConsent: false },
  shippingAddress: address,
  paymentMethod: "cod" as const,
  ...over,
});
async function token(to: string, template: string, field: string) {
  const [r] = await db.select({ v: emailOutbox.variables }).from(emailOutbox).where(and(eq(emailOutbox.toEmail, to), eq(emailOutbox.templateId, template))).orderBy(desc(emailOutbox.createdAt)).limit(1);
  return String((r!.v as Record<string, string>)[field]).split("/").pop()!;
}
async function buyer(s: S) {
  const email = `h2buyer${++n}@example.test`;
  await buyerSignUp(db, s.store, { name: "Asha Buyer", email, password: PW }, BASE);
  const session = await buyerVerifyEmail(db, s.store, await token(email, "buyer_email_verify", "verifyUrl"), PW);
  return { email, ctx: (await resolveBuyerSession(db, s.store, session.token))! };
}

describe("variants", () => {
  it("an archived variant can be restored with its stock, but not next to a twin", async () => {
    const s = await shop();
    await archiveVariant(db, s.ctx, s.store.id, s.variant.id);
    await restoreVariant(db, s.ctx, s.store.id, s.variant.id);
    const d = await getProduct(db, s.ctx, s.store.id, s.product.id);
    expect(d.variants.map((v) => v.id)).toEqual([s.variant.id]);
    await archiveVariant(db, s.ctx, s.store.id, s.variant.id);
    await createVariant(db, s.ctx, s.store.id, s.product.id, { sku: `H2-${++n}`, title: "M again", optionValues: { size: "m" } });
    await expect(restoreVariant(db, s.ctx, s.store.id, s.variant.id)).rejects.toMatchObject({ code: "conflict" });
  });

  it("restoring is refused for other tenants and for roles that cannot edit the catalogue", async () => {
    const s = await shop();
    const other = await shop();
    await archiveVariant(db, s.ctx, s.store.id, s.variant.id);
    await expect(restoreVariant(db, other.ctx, s.store.id, s.variant.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(restoreVariant(db, other.ctx, other.store.id, s.variant.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(restoreVariant(db, { ...s.ctx, role: "analyst" }, s.store.id, s.variant.id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("two active variants cannot share the same options, also when saved at the same moment", async () => {
    const s = await shop();
    await expect(createVariant(db, s.ctx, s.store.id, s.product.id, { sku: `H2-${++n}`, title: "Twin", optionValues: { size: "m" } })).rejects.toMatchObject({ code: "conflict", fieldErrors: { options: expect.any(String) } });
    const { variant: l } = await createVariant(db, s.ctx, s.store.id, s.product.id, { sku: `H2-${++n}`, title: "L", optionValues: { Size: "L" } });
    await expect(updateVariant(db, s.ctx, s.store.id, l.id, { optionValues: { Size: "M" } })).rejects.toMatchObject({ code: "conflict" });
    await expect(updateVariant(db, s.ctx, s.store.id, l.id, { title: "Large", optionValues: { Size: "L" } })).resolves.toMatchObject({ title: "Large" });
    const both = await Promise.allSettled(["a", "b"].map((k) => createVariant(db, s.ctx, s.store.id, s.product.id, { sku: `H2-${k}-${++n}`, title: "XL", optionValues: { Size: "XL" } })));
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("archiving a variant frees its photos, and the main photo comes first for shoppers", async () => {
    const s = await shop();
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const [a] = await db.insert(mediaAssets).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, kind: "original", width: 10, height: 10, bytes: 10, contentHash: `h2-${++n}`, provenance: {} as never, keptAt: new Date() }).returning();
      ids.push(a!.id);
      await db.insert(mediaRenditions).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, assetId: a!.id, label: 800, storage: "database", storageKey: `k-${a!.id}`, etag: `e-${a!.id}`, width: 10, height: 10, bytes: 10 });
      await db.insert(productMedia).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, productId: s.product.id, assetId: a!.id, position: i, isPrimary: i === 1, variantId: i === 0 ? s.variant.id : null });
    }
    const images = await publicImagesByProduct(db, s.store, [s.product.id]);
    expect(images.get(s.product.id)!.map((i) => i.variantId)).toEqual([null, s.variant.id]);
    await archiveVariant(db, s.ctx, s.store.id, s.variant.id);
    const rows = await db.select().from(productMedia).where(eq(productMedia.productId, s.product.id));
    expect(rows.map((r) => r.variantId)).toEqual([null, null]);
  });
});

describe("categories", () => {
  it("a category can be edited; removing it leaves its products sellable and savable", async () => {
    const s = await shop();
    const c = await createCategory(db, s.ctx, s.store.id, { name: "Festive" });
    await updateProduct(db, s.ctx, s.store.id, s.product.id, { categoryId: c.id });
    await expect(updateCategory(db, s.ctx, s.store.id, c.id, { name: "Festive wear", taxRateBp: 500 })).resolves.toMatchObject({ name: "Festive wear", taxRateBp: 500 });
    await archiveCategory(db, s.ctx, s.store.id, c.id);
    const [p] = await db.select().from(products).where(eq(products.id, s.product.id));
    expect(p).toMatchObject({ categoryId: null, status: "active" });
    await expect(updateProduct(db, s.ctx, s.store.id, s.product.id, { name: "Kurta set" })).resolves.toMatchObject({ name: "Kurta set" });
    // Adding the same name again brings it back instead of claiming it already exists.
    await expect(createCategory(db, s.ctx, s.store.id, { name: "Festive" })).resolves.toMatchObject({ id: c.id, name: "Festive", archivedAt: null, taxRateBp: null });
    await expect(createCategory(db, s.ctx, s.store.id, { name: "Festive" })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("category names and studio options", () => {
  it("a renamed category does not block its old name, two active ones cannot share a name, a removed one cannot be edited", async () => {
    const s = await shop();
    const a = await createCategory(db, s.ctx, s.store.id, { name: "Shirts" });
    await updateCategory(db, s.ctx, s.store.id, a.id, { name: "Tops" });
    const b = await createCategory(db, s.ctx, s.store.id, { name: "Shirts" });
    expect(b.slug).not.toBe(a.slug);
    await expect(createCategory(db, s.ctx, s.store.id, { name: "tops" })).rejects.toMatchObject({ code: "conflict" });
    await expect(updateCategory(db, s.ctx, s.store.id, b.id, { name: "Tops" })).rejects.toMatchObject({ code: "conflict" });
    await db.update(categories).set({ name: "Tops" }).where(eq(categories.id, b.id)); // a twin saved by an older version
    await expect(updateCategory(db, s.ctx, s.store.id, b.id, { name: "Tops", taxRateBp: 500 })).resolves.toMatchObject({ taxRateBp: 500 });
    await archiveCategory(db, s.ctx, s.store.id, b.id);
    await expect(updateCategory(db, s.ctx, s.store.id, b.id, { name: "Gone" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("a variant price of 0 is refused by the catalogue itself", async () => {
    const s = await shop();
    await expect(updateVariant(db, s.ctx, s.store.id, s.variant.id, { priceOverrideMinor: 0 })).rejects.toMatchObject({ code: "validation" });
  });

  it("a studio draft with the same option twice, or an option priced 0, creates nothing", async () => {
    const s = await shop();
    const base = { title: "", price: "", stock: "1" };
    for (const options of [
      [{ ...base, sku: "ST-A", options: "Size: M" }, { ...base, sku: "ST-B", options: "size: m" }],
      [{ ...base, sku: "ST-A", options: "Size: M", price: "0" }],
    ]) {
      const [draft] = await db.insert(productStudioDrafts).values({ tenantId: s.ctx.tenantId, storeId: s.store.id, data: { name: "Tee", title: "Studio Tee", price: "100", variants: options } } as never).returning();
      await expect(completeStudioDraft(db, s.ctx, s.store.id, draft!.id)).rejects.toMatchObject({ code: "validation" });
    }
    expect(await db.select().from(products).where(and(eq(products.storeId, s.store.id), eq(products.name, "Studio Tee")))).toHaveLength(0);
  });
});

describe("text with line breaks typed on a web form", () => {
  it("is accepted, while other control characters are still refused", async () => {
    const s = await shop();
    const { order: o } = await placeOrder(db, order(s));
    await addOrderNote(db, s.ctx, s.store.id, o.id, { body: "Line one\r\nLine two" });
    const notes = await listOrderNotes(db, { tenantId: s.ctx.tenantId, storeId: s.store.id, orderId: o.id });
    expect(notes[0]!.body).toMatch(/Line one\r?\nLine two/);
    await expect(addOrderNote(db, s.ctx, s.store.id, o.id, { body: "bad\u0007" })).rejects.toMatchObject({ code: "validation" });
  });
});

describe("delivery and pickup", () => {
  it("asks for the state or PIN code before saying an address cannot be served", async () => {
    const s = await shop();
    const lines = [{ variantId: s.variant.id, quantity: 1 }];
    const zone = await createShippingZone(db, s.ctx, s.store.id, { name: "Chennai", countries: ["IN"], states: ["TN"], postalPrefixes: ["600"] });
    await createShippingRate(db, s.ctx, s.store.id, zone.id, { name: "City", type: "flat", priceMinor: 5000 });
    const status = async (destination: Record<string, string>) => (await quoteCart(db, s.store.id, lines, { destination: destination as never })).shipping.status;
    expect(await status({ country: "IN" })).toBe("address_needed");
    expect(await status({ country: "IN", stateCode: "TN" })).toBe("address_needed");
    expect(await status({ country: "IN", stateCode: "MH" })).toBe("undeliverable");
    expect(await status({ country: "IN", stateCode: "TN", postalCode: "641001" })).toBe("undeliverable");
    expect(await status({ country: "IN", stateCode: "TN", postalCode: "60" })).toBe("address_needed"); // still typing
    expect(await status({ country: "US" })).toBe("undeliverable");
    expect(await status({ country: "IN", stateCode: "TN", postalCode: "600001" })).not.toBe("undeliverable");
  });

  it("a pickup order needs no address; a delivery order still does", async () => {
    const s = await shop({ pickupEnabled: true });
    const placed = await placeOrder(db, order(s, { shippingAddress: undefined, shippingOptionId: "pickup" }));
    expect(placed.order.shippingMethod).toMatchObject({ kind: "pickup" });
    expect(placed.order.shippingAddress).toMatchObject({ line1: "Collected from the store" });
    await expect(placeOrder(db, order(s, { shippingAddress: undefined }))).rejects.toMatchObject({ code: "validation", fieldErrors: { "shippingAddress.line1": "Enter the street address." } });
    const closed = await shop();
    await expect(placeOrder(db, order(closed, { shippingAddress: undefined, shippingOptionId: "pickup" }))).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("pickup is always somebody's own choice", () => {
  async function zoned() {
    const s = await shop({ pickupEnabled: true, pickupInstructions: "Counter 2" });
    const zone = await createShippingZone(db, s.ctx, s.store.id, { name: "TN", countries: ["IN"], states: ["TN"] });
    await createShippingRate(db, s.ctx, s.store.id, zone.id, { name: "City", type: "flat", priceMinor: 5000 });
    return s;
  }
  const far = { line1: "9 Lake Road", city: "Bengaluru", state: "KA", stateCode: "KA", postalCode: "560001", country: "IN" };

  it("an address outside every zone is refused, never turned into a pickup", async () => {
    const s = await zoned();
    const q = await quoteCart(db, s.store.id, [{ variantId: s.variant.id, quantity: 1 }], { destination: { country: "IN", stateCode: "KA", postalCode: "560001" } });
    expect(q.shipping).toMatchObject({ status: "undeliverable", selectedId: null });
    expect(q.shipping.options.map((o) => o.id)).toEqual(["pickup"]);
    await expect(placeOrder(db, order(s, { shippingAddress: far }))).rejects.toMatchObject({ code: "validation" });
    const manual = { idempotencyKey: `man-${++n}-abcdefgh`, lines: [{ variantId: s.variant.id, quantity: 1 }], customer: { name: "Ravi", phone: "9000000001", marketingConsent: false } };
    await expect(createManualOrder(db, s.ctx, s.store.id, { ...manual, shippingAddress: far })).rejects.toMatchObject({ code: "validation" });
    const picked = await createManualOrder(db, s.ctx, s.store.id, { ...manual, shippingOptionId: "pickup" });
    expect(picked.order.shippingMethod).toMatchObject({ kind: "pickup" });
  });

  it("pickup switched off during checkout is a changed cart, not a wrong postal code", async () => {
    const s = await zoned();
    await updateCommerceSettings(db, s.ctx, s.store.id, { pickupEnabled: false });
    await expect(placeOrder(db, order(s, { shippingAddress: undefined, shippingOptionId: "pickup" }))).rejects.toMatchObject({ code: "conflict" });
  });

  it("emails say ready to collect and collected", async () => {
    const s = await zoned();
    const placed = await placeOrder(db, order(s, { shippingAddress: undefined, shippingOptionId: "pickup" }));
    for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, placed.order.id, to);
    const mails = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, placed.order.contactEmail!));
    const vars = (id: string) => mails.find((m) => m.templateId === id)!.variables as never;
    expect((vars("order_placed") as { paymentText: string }).paymentText).toMatch(/at the store/);
    const ready = emailTemplates.order_shipped.render(vars("order_shipped"));
    expect(ready.subject).toMatch(/ready to collect/);
    expect(ready.text).toMatch(/Counter 2/);
    expect(ready.text).not.toMatch(/shipped|tracking details/);
    expect(emailTemplates.order_delivered.render(vars("order_delivered")).text).toMatch(/as collected/);
  });
});

describe("long pickup instructions", () => {
  it("an emoji where the email text ends never blocks the order, and 300 characters arrive whole", async () => {
    for (const text of ["x".repeat(199) + "\u{1F600} open till late", "y".repeat(299)]) {
      const s = await shop({ pickupEnabled: true, pickupInstructions: text });
      const placed = await placeOrder(db, order(s, { shippingAddress: undefined, shippingOptionId: "pickup" }));
      for (const to of ["confirmed", "packed", "shipped"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, placed.order.id, to);
      const [mail] = await db.select().from(emailOutbox).where(and(eq(emailOutbox.toEmail, placed.order.contactEmail!), eq(emailOutbox.templateId, "order_shipped")));
      expect((mail!.variables as { carrierText: string }).carrierText).toBe(text);
    }
    expect(cut("ab\u{1F600}", 3)).toBe("ab");
  });
});

describe("signed-in buyer", () => {
  it("can ask for a return from their own order page, and nobody else can", async () => {
    const s = await shop({ returnWindowDays: 7 });
    const a = await buyer(s);
    const b = await buyer(s);
    const { order: o } = await placeOrder(db, order(s, { customer: { name: "Asha Buyer", email: a.email, marketingConsent: false } }));
    await claimGuestOrders(db, a.ctx);
    for (const to of ["confirmed", "packed", "shipped", "delivered"] as const) await advanceOrderStatus(db, s.ctx, s.store.id, o.id, to);
    const detail = await getBuyerOrder(db, a.ctx, o.orderNumber);
    const item = detail.view.returnPolicy.items[0]!;
    const input = { items: [{ orderItemId: item.orderItemId, quantity: 1 }], reason: "Too small", resolution: "refund" as const, idempotencyKey: `ret-${++n}-abcdefgh` };
    await expect(requestBuyerReturn(db, b.ctx, o.orderNumber, input)).rejects.toMatchObject({ code: "not_found" });
    await requestBuyerReturn(db, a.ctx, o.orderNumber, input);
    expect((await getBuyerOrder(db, a.ctx, o.orderNumber)).view.returns).toHaveLength(1);
  });

  it("asking for too many reset links leaves the last one working", async () => {
    const s = await shop();
    const a = await buyer(s);
    for (let i = 0; i < BUYER_RESET_MAX_PER_HOUR + 2; i += 1) await requestBuyerPasswordReset(db, s.store, a.email, BASE);
    expect(await buyerTokenUsable(db, s.store, "password_reset", await token(a.email, "buyer_password_reset", "resetUrl"))).toBe(true);
  });
});

describe("redirects", () => {
  it("says when the old address still shows a page or the new one shows none", async () => {
    const s = await shop();
    const ref = { id: s.store.id, tenantId: s.ctx.tenantId };
    const ok = await createRedirect(db, s.ctx, s.store.id, { fromPath: "/old-kurta", toPath: `/products/${s.product.slug}` });
    expect(await redirectNotes(db, ref, ok)).toEqual([]);
    const notes = await redirectNotes(db, ref, { fromPath: "/shop", toPath: "/products/no-such-thing" });
    expect(notes).toHaveLength(2);
  });
});
