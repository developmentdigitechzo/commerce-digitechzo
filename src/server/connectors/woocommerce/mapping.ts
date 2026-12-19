/**
 * Pure mapping from WooCommerce REST/webhook payloads to the connector mirror rows. Untrusted input:
 * every field is validated, bounded and normalized; unknown fields are dropped. Customer personal data
 * (names, emails, phones, addresses) is NEVER mapped: the mirror keeps only what dashboards need.
 */
import { z } from "zod";

const MAX_NAME = 300;

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#039;": "'", "&#39;": "'", "&nbsp;": " " };

/** Strips tags, decodes common entities, removes control characters, collapses spaces and bounds length. */
export function cleanText(value: unknown, max = MAX_NAME): string {
  if (typeof value !== "string") return "";
  const out = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#0?39|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d{1,6});/g, (_m, d: string) => {
      const n = Number(d);
      return n > 31 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ";
    })
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const bounded = out.length > max ? out.slice(0, max) : out;
  return bounded.isWellFormed() ? bounded : bounded.toWellFormed();
}

/** Decimal money string as WooCommerce sends it ("19.99"); anything else becomes null. */
export function cleanAmount(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value.toFixed(2);
  if (typeof value !== "string") return null;
  const v = value.trim();
  return /^\d{1,12}(\.\d{1,6})?$/.test(v) ? v : null;
}

/** WooCommerce `*_gmt` fields have no zone suffix; they are UTC. */
export function wooDate(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return null;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const externalId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const shortCode = (max: number) => z.string().max(max).regex(/^[a-z0-9_-]*$/i).catch("");

const categorySchema = z.object({
  id: externalId,
  name: z.unknown().optional(),
  slug: z.unknown().optional(),
  parent: z.number().int().nonnegative().catch(0).optional(),
});

const productSchema = z.object({
  id: externalId,
  name: z.unknown().optional(),
  type: shortCode(40).optional(),
  status: shortCode(40).optional(),
  sku: z.unknown().optional(),
  price: z.unknown().optional(),
  regular_price: z.unknown().optional(),
  stock_status: shortCode(40).nullable().optional(),
  stock_quantity: z.number().int().nullable().catch(null).optional(),
  categories: z.array(z.object({ id: externalId, name: z.unknown().optional() })).max(100).catch([]).optional(),
  permalink: z.unknown().optional(),
  date_modified_gmt: z.unknown().optional(),
  variations: z.array(z.number().int().positive()).max(1000).catch([]).optional(),
  attributes: z.array(z.object({ name: z.unknown().optional(), option: z.unknown().optional() })).max(50).catch([]).optional(),
});

const orderSchema = z.object({
  id: externalId,
  number: z.union([z.string(), z.number()]).optional(),
  status: shortCode(40).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable().catch(null).optional(),
  total: z.unknown().optional(),
  customer_id: z.number().int().nonnegative().catch(0).optional(),
  date_created_gmt: z.unknown().optional(),
  date_modified_gmt: z.unknown().optional(),
  line_items: z.array(z.unknown()).max(10_000).catch([]).optional(),
});

export interface MappedCategory {
  externalId: string;
  name: string;
  slug: string;
  parentExternalId: string | null;
}

export interface MappedProduct {
  kind: "product" | "variation";
  externalId: string;
  parentExternalId: string | null;
  name: string;
  productType: string;
  status: string;
  sku: string;
  price: string | null;
  regularPrice: string | null;
  stockStatus: string | null;
  stockQuantity: number | null;
  categories: { id: string; name: string }[];
  permalink: string | null;
  externalModifiedAt: Date | null;
  /** External ids of variations (variable products only), bounded. */
  variationIds: string[];
}

export interface MappedOrder {
  externalId: string;
  number: string;
  status: string;
  currency: string | null;
  total: string | null;
  itemCount: number;
  /** Opaque WooCommerce customer id (0 = guest). Not personal data by itself. */
  customerExternalId: string | null;
  externalCreatedAt: Date | null;
  externalModifiedAt: Date | null;
}

export type MapResult<T> = { ok: true; value: T } | { ok: false; error: string };

function safeLink(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function mapCategory(raw: unknown): MapResult<MappedCategory> {
  const p = categorySchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "Category without a valid id was skipped." };
  return {
    ok: true,
    value: {
      externalId: String(p.data.id),
      name: cleanText(p.data.name) || `Category ${p.data.id}`,
      slug: cleanText(p.data.slug, 200),
      parentExternalId: p.data.parent ? String(p.data.parent) : null,
    },
  };
}

export function mapProduct(raw: unknown, parentExternalId: string | null = null): MapResult<MappedProduct> {
  const p = productSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: parentExternalId ? `A variation of product ${parentExternalId} had no valid id and was skipped.` : "A product without a valid id was skipped." };
  const d = p.data;
  const isVariation = parentExternalId !== null;
  const attrLabel = (d.attributes ?? [])
    .map((a) => cleanText(a.option, 60))
    .filter(Boolean)
    .join(" / ");
  const name = cleanText(d.name) || (isVariation ? attrLabel || `Variation ${d.id}` : `Product ${d.id}`);
  return {
    ok: true,
    value: {
      kind: isVariation ? "variation" : "product",
      externalId: String(d.id),
      parentExternalId,
      name,
      productType: isVariation ? "variation" : d.type || "simple",
      status: d.status || "publish",
      sku: cleanText(d.sku, 120),
      price: cleanAmount(d.price),
      regularPrice: cleanAmount(d.regular_price),
      stockStatus: d.stock_status || null,
      stockQuantity: typeof d.stock_quantity === "number" && Math.abs(d.stock_quantity) < 1e9 ? d.stock_quantity : null,
      categories: (d.categories ?? []).slice(0, 20).map((c) => ({ id: String(c.id), name: cleanText(c.name, 120) })),
      permalink: safeLink(d.permalink),
      externalModifiedAt: wooDate(d.date_modified_gmt),
      variationIds: isVariation ? [] : (d.variations ?? []).slice(0, 500).map(String),
    },
  };
}

export function mapOrder(raw: unknown): MapResult<MappedOrder> {
  const p = orderSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "An order without a valid id was skipped." };
  const d = p.data;
  return {
    ok: true,
    value: {
      externalId: String(d.id),
      number: cleanText(String(d.number ?? d.id), 40) || String(d.id),
      status: d.status || "unknown",
      currency: d.currency ?? null,
      total: cleanAmount(d.total),
      itemCount: (d.line_items ?? []).length,
      customerExternalId: d.customer_id ? String(d.customer_id) : null,
      externalCreatedAt: wooDate(d.date_created_gmt),
      externalModifiedAt: wooDate(d.date_modified_gmt),
    },
  };
}

/** WooCommerce order status -> canonical event name for the shared event intake (null = no event). */
export function orderEventName(topic: string, status: string): "order_created" | "order_completed" | "order_cancelled" | "refund_created" | null {
  if (topic === "order.created") return "order_created";
  if (topic !== "order.updated") return null;
  if (status === "completed") return "order_completed";
  if (status === "cancelled") return "order_cancelled";
  if (status === "refunded") return "refund_created";
  return null;
}
