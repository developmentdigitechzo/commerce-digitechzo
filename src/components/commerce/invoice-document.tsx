import { formatDateTime } from "@/lib/format";
import { indiaStateName } from "@/lib/india-states";
import { formatMinor } from "@/lib/money";
import type { InvoiceView } from "@/server/modules/order-invoice";
import { cx } from "@/components/ui";
import css from "./commerce.module.css";
import { PrintButton } from "./print-button";

const pct = (ppm: number) => `${Number((ppm / 10_000).toFixed(3))}%`;
const TITLE: Record<InvoiceView["kind"], string> = { tax_invoice: "Tax invoice", invoice: "Invoice", order_summary: "Order summary" };
const TENDER = { cash: "Cash", card: "Card at counter", upi: "UPI at counter" } as const;
const PAYMENT: Record<string, string> = {
  pay_on_delivery: "Cash on delivery, not collected yet",
  awaiting_payment: "Online, not paid yet",
  paid: "Paid",
  failed: "Payment failed",
  cancelled: "Payment cancelled",
  refunded: "Refund recorded",
};

/**
 * Printable invoice (plain HTML; the browser's print dialog makes the PDF). Every figure is the one stored
 * on the order. It is titled "Tax invoice" only when a number was issued AND the seller had a tax id then.
 */
export function InvoiceDocument({ invoice: v, backHref }: { invoice: InvoiceView; backHref?: string }) {
  const c = v.currency;
  const a = v.buyer.address;
  const counter = v.source === "counter";
  const state = a.country === "IN" ? (indiaStateName(a.stateCode) ?? a.state) : a.state;
  // An empty column is dropped on narrow phones only, so the amount stays in view. Paper is wide enough for all.
  const hsnCls = v.items.some((i) => i.hsnCode) ? "" : "max-sm:hidden";
  const discCls = v.items.some((i) => i.discountMinor > 0) ? "" : "max-sm:hidden";
  return (
    <div className={cx(css.paper, "mx-auto max-w-3xl text-sm text-black")} data-testid="invoice-page">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {backHref ? <a href={backHref} className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4">Back to the order</a> : <span />}
        <PrintButton />
      </div>
      <div className="animate-rise-in drop-shadow-[0_10px_24px_rgb(11_27_51/0.16)] print:animate-none print:drop-shadow-none">
      <div className={cx(css.receipt, "bg-white p-4 pb-10 sm:p-10 sm:pb-14 print:p-0")}>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-black pb-4">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="invoice-title">{counter && v.kind !== "tax_invoice" ? "Bill / receipt" : TITLE[v.kind]}</h1>
          {v.invoiceNumber !== null ? (
            <p data-testid="invoice-number">Invoice no. {v.invoiceNumber}</p>
          ) : (
            <p data-testid="invoice-pending">No invoice number yet. The store issues it when the order is {v.pickup ? "ready to collect" : "shipped"}.</p>
          )}
          {v.invoicedAt && <p>Invoice date: {formatDateTime(v.invoicedAt, v.timezone)}</p>}
          <p>Order #{v.orderNumber}, placed {formatDateTime(v.placedAt, v.timezone)}</p>
        </div>
        <div className="text-right" data-testid="invoice-seller">
          <p className="font-semibold">{v.seller.legalName ?? v.storeName}</p>
          {v.seller.address && <p className="whitespace-pre-line">{v.seller.address}</p>}
          {v.seller.taxId && (
            <p data-testid="invoice-tax-id">
              {v.seller.taxIdLabel ?? "Tax ID"}: {v.seller.taxId}
            </p>
          )}
        </div>
      </header>

      <section className="mt-4">
        <h2 className="font-semibold">{counter || v.pickup || !v.hasAddress ? "Customer" : "Bill to / ship to"}</h2>
        {counter || !v.hasAddress ? (
          <p>{v.buyer.name}</p>
        ) : (
        <address className="not-italic">
          {v.buyer.name}
          <br />
          {a.line1}
          {a.line2 ? `, ${a.line2}` : ""}
          <br />
          {a.city}
          {state ? `, ${state}` : ""} {a.postalCode}
          <br />
          {a.country}
        </address>
        )}
      </section>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full border-collapse text-left max-sm:text-[0.6875rem] max-sm:leading-4">
          <thead>
            <tr className="border-b border-black">
              <th scope="col" className="py-2 pr-2">Item</th>
              <th scope="col" className={cx("py-2 pr-2", hsnCls)}>HSN</th>
              <th scope="col" className="py-2 pr-2 text-right">Qty</th>
              <th scope="col" className="py-2 pr-2 text-right">Price</th>
              <th scope="col" className={cx("py-2 pr-2 text-right", discCls)}>Discount</th>
              <th scope="col" className="py-2 pr-2 text-right">Tax</th>
              <th scope="col" className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {v.items.map((i, n) => (
              <tr key={n} className="break-inside-avoid border-b border-neutral-300 align-top">
                <td className="py-2 pr-2">
                  {i.productName}
                  {i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""}
                  <span className="block text-xs text-neutral-600">{i.sku}</span>
                </td>
                <td className={cx("py-2 pr-2", hsnCls)}>{i.hsnCode ?? "—"}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{i.quantity}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{formatMinor(i.unitPriceMinor, c)}</td>
                <td className={cx("py-2 pr-2 text-right tabular-nums", discCls)}>{i.discountMinor > 0 ? formatMinor(i.discountMinor, c) : "—"}</td>
                <td className="py-2 pr-2 text-right tabular-nums">
                  {i.taxMinor > 0 ? `${formatMinor(i.taxMinor, c)} (${i.taxRateBp / 100}%)` : "—"}
                </td>
                <td className="py-2 text-right tabular-nums">{formatMinor(i.lineTotalMinor, c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="break-inside-avoid">
      <dl className="ml-auto mt-4 flex max-w-xs flex-col gap-1" data-testid="invoice-totals">
        <Row label="Subtotal" value={formatMinor(v.subtotalMinor, c)} />
        {v.discountMinor > 0 && <Row label={v.discountCode ? `Discount (${v.discountCode})` : "Discount"} value={`− ${formatMinor(v.discountMinor, c)}`} testId="invoice-discount" />}
        {!counter && <Row label={v.shippingName ? `Shipping (${v.shippingName})` : "Shipping"} value={formatMinor(v.shippingMinor - v.codFeeMinor, c)} testId="invoice-shipping" />}
        {v.codFeeMinor > 0 && <Row label="Cash on delivery fee" value={formatMinor(v.codFeeMinor, c)} />}
        {v.taxLines.map((t) => (
          <Row key={`${t.label}-${t.ratePpm}`} label={`${t.label} ${pct(t.ratePpm)}${v.taxInclusive ? " (included in prices)" : ""}`} value={formatMinor(t.amountMinor, c)} testId="invoice-tax" />
        ))}
        <div className="mt-1 flex justify-between border-t border-black pt-2 text-base font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums" data-testid="invoice-total">{formatMinor(v.totalMinor, c)}</dd>
        </div>
        {v.refundedMinor > 0 && <Row label="Refund recorded" value={formatMinor(v.refundedMinor, c)} testId="invoice-refunded" />}
      </dl>
      <p className="mt-4" data-testid="invoice-payment">
        Payment: {counter && v.counterTender && v.paymentStatus === "paid" ? `Received at the counter by the seller (${TENDER[v.counterTender]})` : v.pickup && v.paymentStatus === "pay_on_delivery" ? "Pay at the store, not collected yet" : (PAYMENT[v.paymentStatus] ?? v.paymentStatus)}
      </p>
      {v.kind !== "tax_invoice" && (
        <p className="mt-4 text-xs text-neutral-600" data-testid="invoice-not-tax">
          This document is not a tax invoice{v.invoiceNumber === null ? "" : ": the seller had no tax registration number on record when it was issued"}.
        </p>
      )}
      <p className="mt-2 text-xs text-neutral-600">Tax rates and seller details are set by the seller, who is responsible for them.</p>
      </div>
      </div>
      </div>
    </div>
  );
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex justify-between gap-4" data-testid={testId}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
