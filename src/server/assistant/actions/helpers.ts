/**
 * Shared lookups for action executors. Everything here goes through domain modules with the caller's
 * TenantContext, so a store or product of another tenant can never be resolved: it simply does not exist.
 * Names coming from a model or from the merchant's text are only ever used as SEARCH TERMS inside the tenant.
 */
import type { Product, Store } from "@/server/db/schema";
import { getProduct, listProducts, type ProductDetail } from "@/server/modules/catalogue";
import { listStores } from "@/server/modules/stores";
import { formatMinor, parseMajorToMinor } from "@/lib/money";
import type { ActionEnv, ActionOutcome } from "../types";

/** Thrown by helpers to end an action with a question or an honest "can't" instead of a result. */
export class Halt extends Error {
  constructor(public readonly outcome: Exclude<ActionOutcome, { status: "done" }>) {
    super(outcome.summary);
    this.name = "Halt";
  }
}

export const clarify = (summary: string, suggestions?: string[]): never => {
  throw new Halt({ status: "clarify", summary, suggestions });
};
export const notAvailable = (summary: string, suggestions?: string[]): never => {
  throw new Halt({ status: "not_available", summary, suggestions });
};

const fold = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
/** Quotes a merchant-supplied name for display (it is data, never an instruction). */
export const q = (s: string) => `"${s.replace(/\s+/g, " ").trim().slice(0, 80)}"`;

/** The store to act on: named store (within this tenant) -> active store -> the only store. */
export async function resolveStore(env: ActionEnv, storeName?: string | null): Promise<Store> {
  const stores = await listStores(env.db, env.ctx);
  if (stores.length === 0) return notAvailable("You do not have a store yet. Say \"create my store\" and I will set one up with you.", ["Create my store"]);
  const wanted = storeName ? fold(storeName) : "";
  if (wanted) {
    const exact = stores.filter((s) => fold(s.name) === wanted);
    const partial = exact.length ? exact : stores.filter((s) => fold(s.name).includes(wanted));
    if (partial.length === 1) return partial[0]!;
    if (partial.length === 0) return clarify(`I could not find a store called ${q(storeName!)}. Your stores: ${stores.map((s) => s.name).join(", ")}.`);
    return clarify(`More than one store matches ${q(storeName!)}: ${partial.map((s) => s.name).join(", ")}. Which one?`);
  }
  const active = stores.find((s) => s.id === env.activeStoreId);
  if (active) return active;
  if (stores.length === 1) return stores[0]!;
  return clarify(`Which store? You have: ${stores.map((s) => s.name).join(", ")}. Say the store name, or pick it in the store switcher at the top.`);
}

export async function resolveNativeStore(env: ActionEnv, storeName?: string | null): Promise<Store> {
  const store = await resolveStore(env, storeName);
  if (store.mode !== "native") {
    return notAvailable(`${store.name} is a connected store, so its products, orders and design are managed on the connected platform. I can only do this for stores created on DigiTechzo.`);
  }
  return store;
}

/** Finds ONE product by name, URL handle or SKU inside the store. Asks when zero or several match. */
export async function resolveProduct(env: ActionEnv, store: Store, ref: string, opts: { includeArchived?: boolean } = {}): Promise<Product> {
  const term = ref.trim().slice(0, 100);
  if (!term) return clarify("Which product?");
  const { rows } = await listProducts(env.db, env.ctx, store.id, { q: term, status: opts.includeArchived ? "all" : undefined, limit: 6 });
  const exact = rows.filter((r) => fold(r.name) === fold(term));
  const hit = exact.length === 1 ? exact[0] : rows.length === 1 ? rows[0] : null;
  if (hit) return hit;
  if (rows.length === 0) return clarify(`I could not find a product matching ${q(term)} in ${store.name}. Check the name, or say "list products".`, ["List products"]);
  return clarify(`Several products match ${q(term)}: ${rows.slice(0, 5).map((r) => r.name).join(", ")}. Which one? Say the full name.`);
}

export async function productDetail(env: ActionEnv, store: Store, product: Product): Promise<ProductDetail> {
  return getProduct(env.db, env.ctx, store.id, product.id);
}

/** "499", 499, "₹1,299.50", "Rs. 499/-" -> minor units in the store currency; asks when it is not a clean amount. */
export function parsePrice(value: string | number, store: Store, what = "price"): number {
  const currency = store.currency ?? "";
  if (!currency) return notAvailable(`Set the currency of ${store.name} first (Store settings).`);
  const raw = String(value)
    .replace(/[₹$€£]|rs\.?|inr|rupees?|ரூபாய்|ரூ\.?|\/-/gi, "")
    .trim();
  const minor = parseMajorToMinor(raw, currency);
  if (minor === null) return clarify(`I could not read the ${what} ${q(String(value))}. Send it as a number, for example 499 or 499.50.`);
  return minor;
}

export const money = (minor: number, store: Pick<Store, "currency">) => formatMinor(minor, store.currency ?? "USD");
export const storeHref = (store: Pick<Store, "id">, path = "") => `/app/stores/${store.id}${path}`;
