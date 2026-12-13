import { formatMinor } from "@/lib/money";
import type { Quote } from "@/server/modules/order-quote";

/** Totals exactly as the server computed them. Rows the server returned as zero stay honest ("No charge"). */
export function QuoteTotals({ quote, className }: { quote: Quote; className?: string }) {
  const c = quote.currency;
  const pct = quote.taxRateBp / 100;
  return (
    <dl className={className ?? "flex flex-col gap-2 text-sm"} data-testid="quote-totals">
      <Row label="Subtotal" value={formatMinor(quote.subtotalMinor, c)} />
      <Row label="Shipping" value={quote.shippingMinor === 0 ? "No charge" : formatMinor(quote.shippingMinor, c)} />
      {quote.taxRateBp > 0 && (
        <Row
          label={quote.taxInclusive ? `Tax (${pct}%, included in prices)` : `Tax (${pct}%)`}
          value={formatMinor(quote.taxMinor, c)}
        />
      )}
      <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-sf-border pt-3 text-base font-semibold text-sf-text">
        <dt>Total</dt>
        <dd className="tabular-nums" data-testid="quote-total">{formatMinor(quote.totalMinor, c)}</dd>
      </div>
    </dl>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sf-text">
      <dt className="text-sf-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
