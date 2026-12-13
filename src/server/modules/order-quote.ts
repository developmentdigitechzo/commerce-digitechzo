/**
 * Cart pricing. Prices come ONLY from the catalogue (active product, non-archived variant, variant
 * override rule); the client supplies variant ids and quantities and nothing else. Stock problems are
 * reported per line instead of thrown, so a storefront can show them next to the item.
 */
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { inventoryLevels, products, stores, tenants, variants, type Store } from "@/server/db/schema";
import { onlinePaymentProviderId } from "@/server/payments";
import { DomainError } from "./errors";
import { MAX_LINE_QUANTITY, MAX_LINES, MAX_MINOR, assertUuid, parse } from "./order-core";
import { readCommerceSettings, type CommerceSettingsView } from "./order-settings";

export const cartLinesSchema = z
  .array(
    z.object({
      variantId: z.uuid("Invalid item."),
      quantity: z
        .number({ error: "Enter a quantity." })
        .int("Quantity must be a whole number.")
        .min(1, "Quantity must be at least 1.")
        .max(MAX_LINE_QUANTITY, `You can buy at most ${MAX_LINE_QUANTITY} of one item at a time.`),
    }),
  )
  .min(1, "Your cart is empty.")
  .max(MAX_LINES, `A cart can hold at most ${MAX_LINES} different items.`);
export type CartLineInput = z.input<typeof cartLinesSchema>[number];

export type QuoteProblemCode = "unavailable" | "sold_out" | "insufficient_stock";
export interface QuoteProblem {
  code: QuoteProblemCode;
  message: string;
  /** Units that can currently be bought; absent for "unavailable". */
  available?: number;
}

export interface QuoteLine {
  variantId: string;
  quantity: number;
  /** Null when the item cannot be bought at all ("unavailable": nothing about it is revealed). */
  productId: string | null;
  productName: string | null;
  variantSku: string | null;
  variantTitle: string | null;
  optionValues: Record<string, string>;
  unitPriceMinor: number | null;
  lineTotalMinor: number | null;
  trackStock: boolean;
  /** On-hand units; null when stock is not limiting (untracked or backorders allowed). */
  available: number | null;
  problem: QuoteProblem | null;
}

export interface Quote {
  storeId: string;
  currency: string;
  lines: QuoteLine[];
  subtotalMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  taxRateBp: number;
  /** When true the tax is already inside the prices and is not added to the total. */
  taxInclusive: boolean;
  freeShippingOverMinor: number | null;
  /** True only when every line can be bought as requested. */
  orderable: boolean;
  paymentMethods: { cod: boolean; online: boolean };
}

/** Thrown at checkout when the cart changed under the buyer; carries a fresh quote with the problems. */
export class CartNotOrderableError extends DomainError {
  constructor(
    public readonly quote: Quote,
    message = "Some items in your cart changed. Review your cart and try again.",
  ) {
    super("conflict", message);
    this.name = "CartNotOrderableError";
  }
}

export interface Totals {
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
}

/** Pure money rules (integer math, half-up rounding). Tax applies to goods plus shipping. */
export function computeTotals(subtotalMinor: number, s: CommerceSettingsView): Totals {
  const shippingMinor = s.freeShippingOverMinor !== null && subtotalMinor >= s.freeShippingOverMinor ? 0 : s.shippingFlatMinor;
  const base = subtotalMinor + shippingMinor;
  const bp = s.taxRateBp;
  let taxMinor: number;
  let totalMinor: number;
  if (s.taxInclusive) {
    taxMinor = Math.floor((2 * base * bp + (10_000 + bp)) / (2 * (10_000 + bp)));
    totalMinor = base;
  } else {
    taxMinor = Math.floor((base * bp + 5_000) / 10_000);
    totalMinor = base + taxMinor;
  }
  if (totalMinor > MAX_MINOR) throw new DomainError("validation", "This order is too large. Reduce the quantities and try again.");
  return { shippingMinor, taxMinor, totalMinor };
}

type StoreForOrders = Pick<Store, "id" | "tenantId" | "currency">;

/**
 * Resolves a store for PUBLIC use. Unknown, foreign-mode and unparseable ids are plain not_found;
 * a store that exists but is not open gives a clear "unavailable" reason.
 */
export async function loadOrderableStore(db: Db, storeId: string): Promise<StoreForOrders & { currency: string }> {
  assertUuid(storeId, "Store");
  const [row] = await db
    .select({ store: stores, tenantStatus: tenants.status })
    .from(stores)
    .innerJoin(tenants, eq(tenants.id, stores.tenantId))
    .where(eq(stores.id, storeId))
    .limit(1);
  if (!row || row.store.mode !== "native") throw new DomainError("not_found", "Store not found.");
  const { store } = row;
  if (row.tenantStatus !== "active") throw new DomainError("unavailable", "This store is not taking orders right now.");
  if (store.status === "draft") throw new DomainError("unavailable", "This store is not open for orders yet.");
  if (store.status === "paused") throw new DomainError("unavailable", "This store is not taking orders right now.");
  if (store.status !== "active") throw new DomainError("unavailable", "This store is closed.");
  if (!store.currency) throw new DomainError("unavailable", "This store is not ready to take orders.");
  return { id: store.id, tenantId: store.tenantId, currency: store.currency };
}

export function methodsAvailable(s: CommerceSettingsView): { cod: boolean; online: boolean } {
  return { cod: s.codEnabled, online: s.onlinePaymentEnabled && onlinePaymentProviderId() !== null };
}

/** Validates and merges duplicate variants. Limits are validation errors; stock is not. */
export function normalizeCartLines(input: unknown): { variantId: string; quantity: number }[] {
  return mergeCartLines(parse(cartLinesSchema, input));
}

export function mergeCartLines(lines: CartLineInput[]): { variantId: string; quantity: number }[] {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
  for (const [variantId, quantity] of merged) {
    if (quantity > MAX_LINE_QUANTITY) {
      throw new DomainError("validation", `You can buy at most ${MAX_LINE_QUANTITY} of one item at a time.`, { [`lines.${variantId}`]: "Too many of one item." });
    }
  }
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

/** Prices already-normalized lines against the catalogue. Works on a db handle or a transaction. */
export async function priceCart(
  db: Db,
  store: StoreForOrders & { currency: string },
  settings: CommerceSettingsView,
  lines: { variantId: string; quantity: number }[],
): Promise<Quote> {
  const rows = await db
    .select({
      variant: variants,
      product: products,
      onHand: inventoryLevels.onHand,
      allowNegative: inventoryLevels.allowNegative,
    })
    .from(variants)
    .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.storeId, variants.storeId), eq(products.id, variants.productId)))
    .leftJoin(
      inventoryLevels,
      and(
        eq(inventoryLevels.tenantId, variants.tenantId),
        eq(inventoryLevels.storeId, variants.storeId),
        eq(inventoryLevels.variantId, variants.id),
      ),
    )
    .where(
      and(
        eq(variants.tenantId, store.tenantId),
        eq(variants.storeId, store.id),
        inArray(
          variants.id,
          lines.map((l) => l.variantId),
        ),
      ),
    );
  const byId = new Map(rows.map((r) => [r.variant.id, r]));

  const out: QuoteLine[] = lines.map((l) => {
    const r = byId.get(l.variantId);
    if (!r || r.variant.archivedAt || r.product.status !== "active" || (r.variant.priceOverrideMinor ?? r.product.basePriceMinor) <= 0) {
      return {
        variantId: l.variantId,
        quantity: l.quantity,
        productId: null,
        productName: null,
        variantSku: null,
        variantTitle: null,
        optionValues: {},
        unitPriceMinor: null,
        lineTotalMinor: null,
        trackStock: false,
        available: null,
        problem: { code: "unavailable", message: "This item is no longer available." },
      };
    }
    const unit = r.variant.priceOverrideMinor ?? r.product.basePriceMinor;
    const limited = r.variant.trackStock && !(r.allowNegative ?? false);
    const onHand = r.onHand ?? 0;
    let problem: QuoteProblem | null = null;
    if (limited && onHand <= 0) problem = { code: "sold_out", message: "Sold out.", available: 0 };
    else if (limited && l.quantity > onHand) {
      problem = { code: "insufficient_stock", message: `Only ${onHand} left.`, available: onHand };
    }
    return {
      variantId: l.variantId,
      quantity: l.quantity,
      productId: r.product.id,
      productName: r.product.name,
      variantSku: r.variant.sku,
      variantTitle: r.variant.title,
      optionValues: r.variant.optionValues,
      unitPriceMinor: unit,
      lineTotalMinor: unit * l.quantity,
      trackStock: r.variant.trackStock,
      available: limited ? onHand : null,
      problem,
    };
  });

  const subtotalMinor = out.reduce((s, l) => s + (l.lineTotalMinor ?? 0), 0);
  if (subtotalMinor > MAX_MINOR) throw new DomainError("validation", "This order is too large. Reduce the quantities and try again.");
  const totals = computeTotals(subtotalMinor, settings);
  return {
    storeId: store.id,
    currency: store.currency,
    lines: out,
    subtotalMinor,
    ...totals,
    taxRateBp: settings.taxRateBp,
    taxInclusive: settings.taxInclusive,
    freeShippingOverMinor: settings.freeShippingOverMinor,
    orderable: out.every((l) => l.problem === null),
    paymentMethods: methodsAvailable(settings),
  };
}

/**
 * PUBLIC cart quote (no user context). The store is the only identity: tenant comes from it.
 * Throws for structural problems (empty/oversized cart, bad quantity, closed store); reports sold-out,
 * short-stock and withdrawn items per line.
 */
export async function quoteCart(db: Db, storeId: string, lines: CartLineInput[]): Promise<Quote> {
  const normalized = normalizeCartLines(lines);
  const store = await loadOrderableStore(db, storeId);
  const settings = await readCommerceSettings(db, store.tenantId, store.id);
  return priceCart(db, store, settings, normalized);
}
