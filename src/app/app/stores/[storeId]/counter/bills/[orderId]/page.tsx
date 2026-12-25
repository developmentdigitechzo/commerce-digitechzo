import { notFound } from "next/navigation";
import { InvoiceDocument } from "@/components/commerce/invoice-document";
import { ActionForm, AField } from "@/components/commerce/action-form";
import { Alert, ButtonLink, Card } from "@/components/ui";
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
        {sale.voidedAt ? (
          <Alert tone="warning"><span data-testid="bill-voided">This bill was voided{sale.voidReason ? `: ${sale.voidReason}` : ""}. The items went back to stock and the refund is recorded.</span></Alert>
        ) : (
          <Alert tone="success"><span data-testid="bill-saved">Bill saved. {tenderText} of {formatMinor(sale.tenderedMinor, invoice.currency)} recorded as received{sale.changeMinor > 0 ? `; change given ${formatMinor(sale.changeMinor, invoice.currency)}` : ""}. Stock is updated.</span></Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/app/stores/${store.id}/counter`}>New bill</ButtonLink>
          <ButtonLink href={`/app/stores/${store.id}/orders/${orderId}`} variant="secondary">Open as order</ButtonLink>
        </div>
        {!sale.voidedAt && can(ctx.role, "orders.refund") && (
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold text-navy-900">Void this bill</h2>
            <p className="mb-3 text-sm text-graphite-600">Puts the items back in stock and records a full refund. You hand the money back yourself; DigiTechzo does not move money.</p>
            <ActionForm action={voidBillAction} testId="void-form" className="flex flex-col gap-3 sm:max-w-md">
              <input type="hidden" name="storeId" value={store.id} />
              <input type="hidden" name="orderId" value={orderId} />
              <AField label="Reason" name="reason" maxLength={300} />
              <div><SubmitButton variant="danger" pendingLabel="Voiding…">Void bill</SubmitButton></div>
            </ActionForm>
          </Card>
        )}
      </div>
      <InvoiceDocument invoice={invoice} />
    </div>
  );
}
