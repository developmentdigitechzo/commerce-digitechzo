import { notFound } from "next/navigation";
import { InvoiceDocument } from "@/components/commerce/invoice-document";
import { ActionForm, AField } from "@/components/commerce/action-form";
import { ButtonLink, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Confetti, commerceCss as css } from "@/components/commerce/pieces";
import { SubmitButton } from "@/components/submit-button";
import { formatMinor } from "@/lib/money";
import { voidBillAction } from "@/server/actions/ops";
import { getCounterSaleForOrder } from "@/server/modules/counter";
import { isDomainError } from "@/server/modules/errors";
import { getInvoiceForMerchant } from "@/server/modules/order-invoice";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../../../commerce-shared";

export const metadata = { title: "Counter bill" };
export const dynamic = "force-dynamic";

/** The celebration plays for a bill that was just saved, not when an old bill is opened. */
const justNow = (d: Date) => Date.now() - d.getTime() < 90_000;

export default async function CounterBillPage({ params }: { params: Promise<{ storeId: string; orderId: string }> }) {
  const { storeId, orderId } = await params;
  const page = await loadCommercePage(storeId, "Counter bill", "counter.bill");
  if (page.blocked) return page.blocked;
  const { ctx, db, store } = page;
  const sale = await getCounterSaleForOrder(db, ctx, store.id, orderId).catch((e) => {
    if (isDomainError(e)) notFound();
    throw e;
  });
  if (!sale) notFound();
  const invoice = await getInvoiceForMerchant(db, ctx, store.id, orderId);
  const tenderText = sale.tender === "cash" ? "Cash" : sale.tender === "card" ? "Card at counter" : "UPI at counter";
  return (
    <div className="mx-auto max-w-3xl" data-testid="counter-bill-page">
      <div className="mb-4 flex flex-col gap-3 print:hidden">
        <section className={cx("relative overflow-hidden rounded-[var(--radius-panel)] p-5 sm:p-7", sale.voidedAt ? "hue-marigold bg-graphite-100" : "hue-green bg-hue-soft")}>
          {!sale.voidedAt && justNow(invoice.placedAt) && <Confetti />}
          <div className="relative flex items-center gap-4">
            <span className={cx(css.stamp, "flex h-16 w-16 shrink-0 items-center justify-center rounded-full", sale.voidedAt ? "bg-graphite-700 text-white" : "bg-hue text-navy-950")}>
              <Icon name={sale.voidedAt ? "close" : "check"} size="lg" />
            </span>
            <div className="min-w-0">
              <p className={cx("text-3xl font-extrabold tracking-[-0.03em] text-navy-900 tabular sm:text-4xl", sale.voidedAt && "line-through decoration-2")}>{formatMinor(invoice.totalMinor, invoice.currency)}</p>
              <p className="mt-1 text-sm text-graphite-900" role="status">
                {sale.voidedAt ? (
                  <span data-testid="bill-voided">This bill was voided{sale.voidReason ? `: ${sale.voidReason}` : ""}. The items went back to stock and the refund is recorded.</span>
                ) : (
                  <span data-testid="bill-saved">Bill saved. {tenderText} of {formatMinor(sale.tenderedMinor, invoice.currency)} recorded as received{sale.changeMinor > 0 ? `; change given ${formatMinor(sale.changeMinor, invoice.currency)}` : ""}. Stock is updated.</span>
                )}
              </p>
            </div>
          </div>
          <div className="relative mt-5 flex flex-wrap gap-2">
            <ButtonLink href={`/app/stores/${store.id}/counter`} className="min-h-12 rounded-full px-6 text-base max-sm:flex-1"><Icon name="add" size="sm" /> New bill</ButtonLink>
            <ButtonLink href={`/app/stores/${store.id}/orders/${orderId}`} variant="secondary" className="min-h-12 rounded-full max-sm:flex-1">Open as order</ButtonLink>
          </div>
        </section>
        {!sale.voidedAt && can(ctx.role, "orders.refund") && (
          <div className="hue-coral rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 sm:p-5">
            <h2 className="flex items-center gap-2 font-bold text-navy-900"><Icon name="retry" className="text-hue-ink" /> Void this bill</h2>
            <p className="mb-3 mt-1 text-sm text-graphite-700">Puts the items back in stock and records a full refund. You hand the money back yourself; DigiTechzo does not move money.</p>
            <ActionForm action={voidBillAction} testId="void-form" className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <input type="hidden" name="storeId" value={store.id} />
              <input type="hidden" name="orderId" value={orderId} />
              <AField label="Reason" name="reason" maxLength={300} />
              <div><SubmitButton variant="danger" pendingLabel="Voiding…">Void bill</SubmitButton></div>
            </ActionForm>
          </div>
        )}
      </div>
      <InvoiceDocument invoice={invoice} />
    </div>
  );
}
