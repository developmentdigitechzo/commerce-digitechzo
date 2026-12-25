import { formatMinor } from "@/lib/money";
import type { Quote } from "@/server/modules/order-quote";

const pct = (ppm: number) => `${Number((ppm / 10_000).toFixed(3))}%`;

/** Totals exactly as the server computed them. Rows the server returned as zero stay honest ("No charge"). */
export function QuoteTotals({ quote, className }: { quote: Quote; className?: string }) {
  const c = quote.currency;
  const ship = quote.shipping;
  const shippingValue =
    ship.status === "address_needed"
      ? "Calculated from your address"
      : ship.status === "undeliverable"
        ? "Not available"
        : quote.shippingMinor - quote.codFeeMinor === 0
          ? "No charge"
          : formatMinor(quote.shippingMinor - quote.codFeeMinor, c);
  return (
    <dl className={className ?? "flex flex-col gap-2 text-sm"} data-testid="quote-totals">
      <Row label="Subtotal" value={formatMinor(quote.subtotalMinor, c)} testId="quote-subtotal" />
      {quote.coupon && <Row label={`Discount (${quote.coupon.code})`} value={`− ${formatMinor(quote.discountMinor, c)}`} testId="quote-discount" />}
      <Row label="Shipping" value={shippingValue} testId="quote-shipping" />
      {quote.codFeeMinor > 0 && <Row label="Cash on delivery fee" value={formatMinor(quote.codFeeMinor, c)} testId="quote-cod-fee" />}
      {quote.taxLines.map((t) => (
        <Row
          key={`${t.label}-${t.ratePpm}`}
          label={quote.taxInclusive ? `${t.label} (${pct(t.ratePpm)}, included in prices)` : `${t.label} (${pct(t.ratePpm)})`}
          value={formatMinor(t.amountMinor, c)}
          testId="quote-tax"
        />
      ))}
      {quote.taxEstimated && quote.taxLines.length > 0 && <p className="text-xs text-sf-muted">Tax can change once your delivery address is known.</p>}
      <div className="mt-1 flex items-baseline justify-between gap-4 border-t-2 border-dashed border-sf-border pt-3 text-lg font-bold text-sf-text">
        <dt>{ship.status === "ok" ? "Total" : "Total before delivery"}</dt>
        <dd className="tabular-nums" data-testid="quote-total"><span key={quote.totalMinor} className="inline-block animate-pop">{formatMinor(quote.totalMinor, c)}</span></dd>
      </div>
    </dl>
  );
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sf-text" data-testid={testId}>
      <dt className="text-sf-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
