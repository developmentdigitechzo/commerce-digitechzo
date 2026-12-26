/**
 * Printable invoice / receipt for an order (HTML page, no PDF dependency).
 *
 * Numbering rule (decision D-I1): the per-store, gap-free invoice number is issued when the order is marked
 * shipped (orders.ts, issueInvoiceInTx). Before that the page is an "Order summary" without a number.
 * The document is called "Tax invoice" ONLY when an invoice number exists AND the seller's tax id was on
 * file when it was issued; otherwise it is an "Invoice" (number, no tax id) or an "Order summary".
 * Everything shown comes from data frozen on the order: lines, coupon shares, tax lines, seller snapshot.
 */
import { PICKUP_ADDRESS_LINE, isPickup } from "@/lib/pickup-words";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { counterSales, orderItems, orderTaxLines, storeCommerceSettings, type InvoiceSeller, type Order, type ShippingAddress } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { DomainError } from "./errors";
import { findOrderByAccessToken, nativeStoreRow } from "./order-access";
import { assertUuid, merchantNativeStore } from "./order-core";
import { summarizeTax } from "./pricing-engine";
import { orders } from "@/server/db/schema";

export type InvoiceKind = "tax_invoice" | "invoice" | "order_summary";

/** Pure: which document this is. */
export function invoiceKind(invoiceNumber: number | null, seller: Pick<InvoiceSeller, "taxId"> | null): InvoiceKind {
  if (invoiceNumber === null) return "order_summary";
  return seller?.taxId ? "tax_invoice" : "invoice";
}

export interface InvoiceView {
  kind: InvoiceKind;
  storeName: string;
  timezone: string | null;
  invoiceNumber: number | null;
  invoicedAt: Date | null;
  orderNumber: number;
  placedAt: Date;
  currency: string;
  /** Snapshot taken when the number was issued; before that, the store's current details. */
  seller: InvoiceSeller;
  buyer: { name: string; address: ShippingAddress };
  items: {
    productName: string;
    variantTitle: string;
    sku: string;
    hsnCode: string | null;
    quantity: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
    discountMinor: number;
    taxRateBp: number;
    taxMinor: number;
  }[];
  subtotalMinor: number;
  discountMinor: number;
  discountCode: string | null;
  shippingMinor: number;
  codFeeMinor: number;
  shippingName: string | null;
  taxInclusive: boolean;
  taxLines: { label: string; ratePpm: number; amountMinor: number }[];
  taxMinor: number;
  totalMinor: number;
  refundedMinor: number;
  paymentMethod: Order["paymentMethod"];
  paymentStatus: Order["paymentStatus"];
  /** "counter" = billed at the shop counter: shown as a receipt without a delivery address. */
  source: Order["source"];
  pickup: boolean;
  /** False when there is no real address to print (collected from the store). */
  hasAddress: boolean;
  /** How staff recorded the money for a counter bill. */
  counterTender: "cash" | "card" | "upi" | null;
}

async function build(db: Db, o: Order, store: { name: string; timezone: string | null }): Promise<InvoiceView> {
  const where = { tenantId: o.tenantId, storeId: o.storeId };
  const [counterRow] = o.source === "counter" ? await db.select({ tender: counterSales.tender }).from(counterSales).where(and(eq(counterSales.tenantId, o.tenantId), eq(counterSales.storeId, o.storeId), eq(counterSales.orderId, o.id))).limit(1) : [];
  const [items, taxLines, settings] = await Promise.all([
    db.select().from(orderItems).where(and(eq(orderItems.tenantId, where.tenantId), eq(orderItems.storeId, where.storeId), eq(orderItems.orderId, o.id))).orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    db.select().from(orderTaxLines).where(and(eq(orderTaxLines.tenantId, where.tenantId), eq(orderTaxLines.storeId, where.storeId), eq(orderTaxLines.orderId, o.id))).limit(200),
    o.invoiceSeller
      ? Promise.resolve(null)
      : db.select().from(storeCommerceSettings).where(and(eq(storeCommerceSettings.tenantId, where.tenantId), eq(storeCommerceSettings.storeId, where.storeId))).limit(1).then((r) => r[0] ?? null),
  ]);
  const seller: InvoiceSeller = o.invoiceSeller ?? { legalName: settings?.sellerLegalName ?? null, address: settings?.sellerAddress ?? null, taxId: settings?.sellerTaxId ?? null, taxIdLabel: settings?.sellerTaxIdLabel ?? null };
  return {
    kind: invoiceKind(o.invoiceNumber, o.invoiceSeller),
    storeName: store.name,
    timezone: store.timezone,
    invoiceNumber: o.invoiceNumber,
    invoicedAt: o.invoicedAt,
    orderNumber: o.orderNumber,
    placedAt: o.placedAt,
    currency: o.currency,
    seller,
    buyer: { name: o.contactName, address: o.shippingAddress },
    items: items.map((i) => ({
      productName: i.productName,
      variantTitle: i.variantTitle,
      sku: i.variantSku,
      hsnCode: i.hsnCode,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      lineTotalMinor: i.lineTotalMinor,
      discountMinor: i.discountMinor,
      taxRateBp: i.taxRateBp,
      taxMinor: i.taxMinor,
    })),
    subtotalMinor: o.subtotalMinor,
    discountMinor: o.discountMinor,
    discountCode: o.discountCode,
    shippingMinor: o.shippingMinor,
    codFeeMinor: o.codFeeMinor,
    shippingName: o.shippingMethod?.name ?? null,
    taxInclusive: o.taxInclusive,
    taxLines: taxLines.length > 0 ? summarizeTax(taxLines) : o.taxMinor > 0 ? [{ label: "Tax", ratePpm: o.taxRateBp * 100, amountMinor: o.taxMinor }] : [],
    taxMinor: o.taxMinor,
    totalMinor: o.totalMinor,
    refundedMinor: o.refundedMinor,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    source: o.source,
    pickup: isPickup(o),
    hasAddress: o.source !== "counter" && o.shippingAddress?.line1 !== PICKUP_ADDRESS_LINE,
    counterTender: (counterRow?.tender as "cash" | "card" | "upi" | undefined) ?? null,
  };
}

export async function getInvoiceForMerchant(db: Db, ctx: TenantContext, storeId: string, orderId: string): Promise<InvoiceView> {
  authorize(ctx, "orders.read");
  const store = await merchantNativeStore(db, ctx, storeId);
  assertUuid(orderId, "Order");
  const [o] = await db.select().from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.id, orderId))).limit(1);
  if (!o) throw new DomainError("not_found", "Order not found.");
  return build(db, o, { name: store.name, timezone: store.timezone });
}

/** Buyer's copy: the private order link token is the proof (same guarantees as the order page). */
export async function getInvoiceByAccessToken(db: Db, storeId: string, token: string): Promise<InvoiceView> {
  const o = await findOrderByAccessToken(db, storeId, token);
  const store = await nativeStoreRow(db, storeId);
  return build(db, o, { name: store?.name ?? "", timezone: store?.timezone ?? null });
}
