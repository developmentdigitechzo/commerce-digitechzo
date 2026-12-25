import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  adjustStock,
  archiveProduct,
  createCategory,
  createProduct,
  createVariant,
  listCategories,
  listProducts,
  slugify,
  updateProduct,
} from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { listLowStock } from "@/server/modules/store-insights";
import { productStatusMeta } from "@/lib/catalogue-status";
import { defineAction, type ActionModule } from "../types";
import { clarify, money, parsePrice, productDetail, q, resolveNativeStore, resolveProduct, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const productRef = z.string().trim().min(1).max(120).describe("Product name, URL handle or SKU as the merchant said it.");
const amount = z.union([z.string().trim().min(1).max(20), z.number().nonnegative()]).describe("Amount in the store currency's main unit, e.g. 499 or 499.50.");
const STOCK_REASONS = ["restock", "correction", "damaged", "returned", "sold", "other"] as const;
const statusLabel = (s: string) => (productStatusMeta as Record<string, { label: string }>)[s]?.label ?? s;

export const catalogueActions: ActionModule = {
  module: "catalogue",
  actions: [
    defineAction({
      name: "products.search",
      title: "Looking up products",
      description: "Lists or searches products by name, handle or SKU, with price, status and stock.",
      input: z.object({ query: z.string().trim().max(100).optional(), status: z.enum(["draft", "active", "archived", "all"]).optional(), store }),
      permission: "catalogue.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const { rows, total } = await listProducts(env.db, env.ctx, s.id, { q: input.query, status: input.status, limit: 8 });
        const what = input.query ? ` matching ${q(input.query)}` : "";
        return {
          status: "done",
          summary: total === 0 ? `No products${what} in ${s.name}.` : `${total} product${total === 1 ? "" : "s"}${what} in ${s.name}${total > rows.length ? `; showing ${rows.length}` : ""}.`,
          cards: [
            {
              kind: "list",
              title: "Products",
              empty: "No products found.",
              items: rows.map((p) => ({
                primary: `${p.name} · ${money(p.basePriceMinor, s)}`,
                secondary: `${statusLabel(p.status)}${p.stockOnHand === null ? "" : ` · ${p.stockOnHand} in stock`}`,
                href: storeHref(s, `/products/${p.id}`),
              })),
              href: storeHref(s, "/products"),
              hrefLabel: "Open products",
            },
          ],
          data: { total, products: rows.map((p) => ({ name: p.name, status: p.status, priceMinor: p.basePriceMinor, stockOnHand: p.stockOnHand })) },
          target: { type: "store", id: s.id, storeId: s.id },
          suggestions: total === 0 ? ["Add a product"] : undefined,
        };
      },
    }),
    defineAction({
      name: "inventory.low_stock",
      title: "Checking stock levels",
      description: "Lists items that are out of stock or low on stock.",
      input: z.object({ onlyOutOfStock: z.boolean().default(false), store }),
      permission: "catalogue.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const res = await listLowStock(env.db, env.ctx, s.id, input.onlyOutOfStock ? { threshold: 0 } : {});
        const label = input.onlyOutOfStock ? "out of stock" : `at or below ${res.threshold} units`;
        return {
          status: "done",
          summary: res.rows.length === 0 ? `Nothing is ${label} in ${s.name}.` : `${res.rows.length}${res.truncated ? "+" : ""} item${res.rows.length === 1 ? " is" : "s are"} ${label} in ${s.name}.`,
          cards: [
            {
              kind: "list",
              title: input.onlyOutOfStock ? "Out of stock" : "Low stock",
              empty: "All tracked items are above the low-stock level.",
              items: res.rows.map((r) => ({
                primary: `${r.productName} (${r.sku})`,
                secondary: r.onHand <= 0 ? "Out of stock" : `${r.onHand} left`,
                href: storeHref(s, `/products/${r.productId}`),
              })),
            },
          ],
          data: { threshold: res.threshold, items: res.rows.map((r) => ({ product: r.productName, sku: r.sku, onHand: r.onHand })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "products.create",
      title: "Adding the product",
      description:
        "Creates a product with a price and one default variant (optional opening stock). New products are drafts unless status is active.",
      input: z.object({
        name: z.string().trim().min(2).max(120),
        price: amount,
        stock: z.number().int().min(0).max(1_000_000).optional(),
        sku: z.string().trim().max(64).optional(),
        description: z.string().trim().max(2000).optional(),
        category: z.string().trim().max(80).optional().describe("Existing category name."),
        status: z.enum(["draft", "active"]).default("draft"),
        store,
      }),
      permission: "catalogue.write",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const priceMinor = parsePrice(input.price, s);
        let categoryId: string | null = null;
        if (input.category) {
          const cats = await listCategories(env.db, env.ctx, s.id);
          const hit = cats.find((c) => c.name.toLowerCase() === input.category!.toLowerCase());
          if (!hit) return clarify(`There is no category called ${q(input.category)} in ${s.name}. Say "create category ${input.category}" first, or add the product without a category.`);
          categoryId = hit.id;
        }
        const product = await createProduct(env.db, env.ctx, s.id, {
          name: input.name,
          basePriceMinor: priceMinor,
          description: input.description ?? "",
          status: input.status,
          categoryId,
        });
        const href = storeHref(s, `/products/${product.id}`);
        const sku = (input.sku || `${slugify(input.name).slice(0, 40) || "ITEM"}-${randomBytes(2).toString("hex")}`).toUpperCase();
        let stockText = "Stock: 0";
        let variantNote = "";
        try {
          await createVariant(env.db, env.ctx, s.id, product.id, { sku, title: "Default", initialStock: input.stock ?? 0, trackStock: true });
          stockText = `Stock: ${input.stock ?? 0}`;
        } catch (e) {
          // The product exists; say exactly what did not happen instead of claiming the whole job.
          variantNote = ` I could not add its stock entry (${isDomainError(e) ? e.message : "unexpected error"}), so it cannot be sold yet. Open the product to add a variant.`;
          stockText = "No variant yet";
        }
        const draft = product.status === "draft";
        return {
          status: "done",
          summary:
            `Added ${q(product.name)} at ${money(priceMinor, s)}${variantNote ? "." : ` with ${input.stock ?? 0} in stock.`}${variantNote}` +
            (draft ? ` It is a draft, so shoppers cannot see it yet.` : "") +
            (!variantNote && input.stock === undefined ? " Tell me how many you have and I will set the stock." : ""),
          cards: [{ kind: "product", title: "Product created", name: product.name, price: money(priceMinor, s), status: statusLabel(product.status), stock: stockText, href }],
          data: { name: product.name, priceMinor, status: product.status, stock: input.stock ?? 0, variantCreated: !variantNote },
          target: { type: "product", id: product.id, storeId: s.id },
          suggestions: draft ? [`Make ${product.name} live`] : undefined,
        };
      },
    }),
    defineAction({
      name: "products.update_price",
      title: "Changing the price",
      description: "Changes a product's base price. Always asks the merchant to confirm first.",
      input: z.object({ product: productRef, price: amount, store }),
      permission: "catalogue.write",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product);
        const next = parsePrice(input.price, s);
        if (next === p.basePriceMinor) return { status: "not_available", summary: `${q(p.name)} already costs ${money(next, s)}. Nothing to change.` };
        return {
          title: "Change price?",
          lines: [`Price: ${money(p.basePriceMinor, s)} → ${money(next, s)}`, "Variants with their own price keep it."],
          target: `Product ${q(p.name)} in ${s.name}`,
          confirmLabel: "Change price",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product);
        const next = parsePrice(input.price, s);
        const updated = await updateProduct(env.db, env.ctx, s.id, p.id, { basePriceMinor: next });
        return {
          status: "done",
          summary: `Done. ${q(updated.name)} now costs ${money(updated.basePriceMinor, s)} (was ${money(p.basePriceMinor, s)}).`,
          cards: [{ kind: "change", title: "Price changed", rows: [{ label: updated.name, before: money(p.basePriceMinor, s), after: money(updated.basePriceMinor, s) }], href: storeHref(s, `/products/${p.id}`), hrefLabel: "Open product" }],
          data: { name: updated.name, priceMinorBefore: p.basePriceMinor, priceMinorAfter: updated.basePriceMinor },
          target: { type: "product", id: p.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "products.set_status",
      title: "Updating the product",
      description: "Makes a product live (active) so shoppers can see it, or moves it back to draft.",
      input: z.object({ product: productRef, status: z.enum(["active", "draft"]), store }),
      permission: "catalogue.write",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product, { includeArchived: true });
        if (p.status === input.status) return { status: "done", summary: `${q(p.name)} is already ${statusLabel(p.status).toLowerCase()}. Nothing changed.`, target: { type: "product", id: p.id, storeId: s.id } };
        const updated = await updateProduct(env.db, env.ctx, s.id, p.id, { status: input.status });
        return {
          status: "done",
          summary: input.status === "active" ? `Done. ${q(updated.name)} is live.${s.status === "active" ? "" : ` ${s.name} itself is not published yet, so shoppers still cannot see it.`}` : `Done. ${q(updated.name)} is a draft again and hidden from shoppers.`,
          cards: [{ kind: "change", title: "Product status", rows: [{ label: updated.name, before: statusLabel(p.status), after: statusLabel(updated.status) }], href: storeHref(s, `/products/${p.id}`), hrefLabel: "Open product" }],
          data: { name: updated.name, status: updated.status },
          target: { type: "product", id: p.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "inventory.adjust",
      title: "Updating stock",
      description: "Adds stock, removes stock, or sets the stock count of a product. A reason is required.",
      input: z.object({
        product: productRef,
        quantity: z.number().int().min(0).max(1_000_000),
        mode: z.enum(["add", "remove", "set"]),
        reason: z.enum(STOCK_REASONS),
        variant: z.string().trim().max(120).optional().describe("SKU or variant title when the product has several variants."),
        store,
      }),
      permission: "catalogue.write",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product);
        const detail = await productDetail(env, s, p);
        if (detail.variants.length === 0) return { status: "not_available", summary: `${q(p.name)} has no variant yet, so it has no stock to change. Open the product and add a variant first.` };
        let v = detail.variants[0]!;
        if (detail.variants.length > 1) {
          const want = (input.variant ?? "").toLowerCase();
          const hits = want ? detail.variants.filter((x) => x.sku.toLowerCase() === want || x.title.toLowerCase() === want) : [];
          if (hits.length !== 1) return clarify(`${q(p.name)} has ${detail.variants.length} variants: ${detail.variants.map((x) => `${x.title} (${x.sku})`).join(", ")}. Which one?`);
          v = hits[0]!;
        }
        const delta = input.mode === "add" ? input.quantity : input.mode === "remove" ? -input.quantity : input.quantity - v.onHand;
        if (delta === 0) return { status: "done", summary: `${q(p.name)} already has ${v.onHand} in stock. Nothing changed.`, target: { type: "variant", id: v.id, storeId: s.id } };
        const res = await adjustStock(env.db, env.ctx, s.id, v.id, { delta, reason: input.reason, note: "Changed through the assistant" });
        return {
          status: "done",
          summary: `Done. ${q(p.name)} stock is now ${res.onHand} (was ${v.onHand}; reason: ${input.reason}).`,
          cards: [{ kind: "change", title: "Stock updated", rows: [{ label: `${p.name} (${v.sku})`, before: String(v.onHand), after: String(res.onHand) }], href: storeHref(s, `/products/${p.id}`), hrefLabel: "Open product" }],
          data: { name: p.name, sku: v.sku, before: v.onHand, after: res.onHand, reason: input.reason },
          target: { type: "variant", id: v.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "products.archive",
      title: "Archiving the product",
      description: "Archives a product: it is hidden from shoppers and from the default list. Nothing is permanently deleted. Always asks to confirm.",
      input: z.object({ product: productRef, store }),
      permission: "catalogue.write",
      risk: "destructive",
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product);
        return {
          title: "Archive this product?",
          lines: ["It will be hidden from shoppers and from your product list.", "It is not deleted: you can restore it from Products → Archived."],
          target: `Product ${q(p.name)} in ${s.name}`,
          confirmLabel: "Archive product",
          danger: true,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolveProduct(env, s, input.product);
        const archived = await archiveProduct(env.db, env.ctx, s.id, p.id);
        return {
          status: "done",
          summary: `Done. ${q(archived.name)} is archived and hidden from shoppers. You can restore it from Products → Archived.`,
          cards: [{ kind: "change", title: "Product archived", rows: [{ label: archived.name, before: statusLabel(p.status), after: statusLabel(archived.status) }], href: storeHref(s, "/products?status=archived"), hrefLabel: "Archived products" }],
          data: { name: archived.name, status: archived.status },
          target: { type: "product", id: p.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "categories.create",
      title: "Creating the category",
      description: "Creates a product category.",
      input: z.object({ name: z.string().trim().min(2).max(80), store }),
      permission: "catalogue.write",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const c = await createCategory(env.db, env.ctx, s.id, { name: input.name });
        return {
          status: "done",
          summary: `Done. Category ${q(c.name)} is created in ${s.name}.`,
          cards: [{ kind: "link", title: `Category ${c.name}`, href: storeHref(s, "/products"), label: "Open products" }],
          data: { name: c.name },
          target: { type: "category", id: c.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "categories.list",
      title: "Listing categories",
      description: "Lists the store's product categories.",
      input: z.object({ store }),
      permission: "catalogue.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const cats = await listCategories(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: cats.length === 0 ? `${s.name} has no categories yet.` : `${s.name} has ${cats.length} categor${cats.length === 1 ? "y" : "ies"}.`,
          cards: [{ kind: "list", title: "Categories", empty: "No categories yet.", items: cats.slice(0, 20).map((c) => ({ primary: c.name })) }],
          data: { categories: cats.slice(0, 20).map((c) => c.name) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
  ],
};
