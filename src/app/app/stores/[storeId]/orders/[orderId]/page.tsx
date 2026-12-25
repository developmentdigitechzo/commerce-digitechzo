import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getOrder } from "@/server/modules/orders";
import { getCancelRequestForOrder } from "@/server/modules/buyer-account";
import { canTransition, orderTransitions } from "@/server/modules/state-machines";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Card, EmptyState, KeyValue, PageHeader, SectionTitle, TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { orderStatusMeta, paymentMethodLabel, paymentStatusMeta } from "@/lib/status";
import { OrderActions, type OrderActionFlags } from "./order-actions";
import { addOrderNoteAction, partialRefundAction, setOrderTagsAction, updateTrackingAction } from "@/server/actions/commerce";
import { orderTaxSummary } from "@/server/modules/orders";
import { REFUND_RECORDED_NOTE } from "@/server/modules/order-refunds";
import { AField, ATextarea, ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { ReturnCard } from "../../returns/return-card";

export const metadata = { title: "Order" };

const NEXT = {
  placed: { to: "confirmed", label: "Confirm order" },
  confirmed: { to: "packed", label: "Mark as packed" },
  packed: { to: "shipped", label: "Mark as shipped" },
  shipped: { to: "delivered", label: "Mark as delivered" },
} as const;

const eventText = (e: { type: string; fromStatus: string | null; toStatus: string | null; paymentFrom: string | null; paymentTo: string | null }) => {
  if (e.type === "placed") return "Order placed";
  if (e.type === "cancelled") return "Order cancelled";
  if (e.type === "status_changed") return `Status: ${e.fromStatus ?? "?"} → ${e.toStatus ?? "?"}`;
  if (e.type === "payment_changed") return `Payment: ${e.paymentFrom ?? "?"} → ${e.paymentTo ?? "?"}`;
  if (e.type === "payment_rejected") return "A payment confirmation was rejected";
  if (e.type === "refund_recorded") return "Refund recorded (no money moved by DigiTechzo)";
  if (e.type === "return_updated") return "Return updated";
  if (e.type === "invoice_issued") return "Invoice number issued";
  if (e.type === "tracking_updated") return "Tracking details updated";
  return e.type;
};

export default async function OrderDetailPage({ params }: { params: Promise<{ storeId: string; orderId: string }> }) {
  const { storeId, orderId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [
    { label: "Stores", href: "/app/stores" },
    { label: store.name, href: `/app/stores/${store.id}` },
    { label: "Orders", href: `/app/stores/${store.id}/orders` },
    { label: "Order" },
  ];
  if (store.mode !== "native" || !can(ctx.role, "orders.read")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Order" />
        <EmptyState title="Orders are not available here" body="This store has no DigiTechzo orders, or your role cannot view them." action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>} />
      </>
    );
  }
  const detail = await getOrder(db, ctx, store.id, orderId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const { order, items, events, taxLines, refunds, returns, notes } = detail;
  const taxSummary = orderTaxSummary(order, taxLines);
  const canRefundRole = can(ctx.role, "orders.refund");
  const canReturns = can(ctx.role, "returns.manage");
  const remainingPaid = order.paymentStatus === "paid" ? order.totalMinor - order.refundedMinor : 0;
  const tz = store.timezone ?? "UTC";
  const cancelRequest = await getCancelRequestForOrder(db, { tenantId: ctx.tenantId, storeId: store.id, orderId: order.id });
  const writable = can(ctx.role, "orders.write");
  const next = NEXT[order.status as keyof typeof NEXT] ?? null;
  const unpaidOnline = order.paymentMethod === "online" && order.paymentStatus !== "paid";
  const flags: OrderActionFlags = {
    next: next && !unpaidOnline ? { to: next.to, label: next.label } : null,
    nextBlockedReason:
      next && unpaidOnline ? "Waiting for the online payment to be confirmed. The order can move forward once it is paid." : null,
    canCancel: canTransition(orderTransitions, order.status, "cancelled"),
    canMarkCash:
      order.paymentMethod === "cod" &&
      order.paymentStatus === "pay_on_delivery" &&
      (order.status === "shipped" || order.status === "delivered" || (order.source === "manual" && order.status !== "cancelled")),
    cashHint:
      order.paymentMethod === "cod" && order.paymentStatus === "pay_on_delivery" && order.source !== "manual" && order.status !== "cancelled" && order.status !== "shipped" && order.status !== "delivered"
        ? "Cash can be marked as collected once the order has shipped."
        : null,
    canRefund: order.paymentStatus === "paid" && canRefundRole,
  };
  const a = order.shippingAddress;

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title={
          <span className="flex flex-wrap items-center gap-2" data-testid="order-title">
            Order #{order.orderNumber}
            <StatusBadge meta={orderStatusMeta[order.status]} />
            <StatusBadge meta={paymentStatusMeta[order.paymentStatus]} />
          </span>
        }
        description={`Placed ${formatDateTime(order.placedAt, store.timezone)} · ${paymentMethodLabel[order.paymentMethod]}${order.source === "manual" ? " · Entered by your team" : order.source === "counter" ? " · Counter sale" : ""}`}
        actions={
          <ButtonLink href={`/app/stores/${store.id}/orders/${order.id}/invoice`} variant="secondary">
            <span data-testid="merchant-invoice-link">{order.invoiceNumber ? `Invoice #${order.invoiceNumber}` : "Order summary"}</span>
          </ButtonLink>
        }
      />
      {order.attentionReason && (
        <div className="mb-5" data-testid="order-attention">
          <Alert tone="warning" title="Needs attention: a payment arrived for a cancelled order">
            {order.attentionReason === "paid_after_expiry"
              ? "The buyer paid after the payment window closed and the order was cancelled automatically. The order was not reopened and its stock stays released. Refund the buyer, or contact them and place a new order."
              : "The buyer paid after this order was cancelled. Refund the buyer or contact them."}{" "}
            Use Record refund once you have returned the money. DigiTechzo does not move money.
          </Alert>
        </div>
      )}
      {cancelRequest && order.status !== "cancelled" && (
        <div className="mb-5" data-testid="order-cancel-request">
          <Alert tone="warning" title="The customer asked to cancel this order">
            Asked on {formatDateTime(cancelRequest.createdAt, store.timezone)}
            {cancelRequest.reason ? `. Their reason: “${cancelRequest.reason}”` : ""}. Nothing was cancelled automatically: cancel the order below if you agree, or contact the customer.
          </Alert>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="flex flex-col gap-5">
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="orders">Items</SectionTitle></div>
            <ul className="divide-y divide-graphite-200 md:hidden">
              {items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block break-words font-medium text-graphite-900">{i.productName}</span>
                    <span className="block text-xs text-graphite-500">{i.variantTitle} · {i.variantSku} · {formatMinor(i.unitPriceMinor, order.currency)} × {i.quantity}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{formatMinor(i.lineTotalMinor, order.currency)}</span>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <table className={tableClass} data-testid="order-items-table">
                <thead className={theadClass}>
                  <tr>
                    <th scope="col" className={thClass}>Item</th>
                    <th scope="col" className={thClass}>SKU</th>
                    <th scope="col" className={`${thClass} text-right`}>Price</th>
                    <th scope="col" className={`${thClass} text-right`}>Qty</th>
                    <th scope="col" className={`${thClass} text-right`}>Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-graphite-200">
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td className={tdClass}>{i.productName}<span className="block text-xs text-graphite-500">{i.variantTitle}</span></td>
                      <td className={`${tdClass} font-mono text-xs`}>{i.variantSku}</td>
                      <td className={`${tdClass} text-right tabular-nums`}>{formatMinor(i.unitPriceMinor, order.currency)}</td>
                      <td className={`${tdClass} text-right tabular-nums`}>{i.quantity}</td>
                      <td className={`${tdClass} text-right tabular-nums`}>{formatMinor(i.lineTotalMinor, order.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <dl className="ml-auto flex max-w-xs flex-col gap-1.5 px-4 py-4 text-sm">
              <Row label="Subtotal" value={formatMinor(order.subtotalMinor, order.currency)} />
              {order.discountMinor > 0 && <Row label={order.discountCode ? `Discount (${order.discountCode})` : "Discount"} value={`− ${formatMinor(order.discountMinor, order.currency)}`} />}
              <Row label={order.shippingMethod ? `Shipping (${order.shippingMethod.name})` : "Shipping"} value={formatMinor(order.shippingMinor - order.codFeeMinor, order.currency)} />
              {order.codFeeMinor > 0 && <Row label="Cash on delivery fee" value={formatMinor(order.codFeeMinor, order.currency)} />}
              {taxSummary.length === 0 && <Row label="Tax" value={formatMinor(0, order.currency)} />}
              {taxSummary.map((t) => (
                <Row key={`${t.label}-${t.ratePpm}`} label={`${t.label} ${Number((t.ratePpm / 10_000).toFixed(3))}%${order.taxInclusive ? " (included)" : ""}`} value={formatMinor(t.amountMinor, order.currency)} />
              ))}
              <div className="flex justify-between border-t border-graphite-200 pt-2 font-semibold text-graphite-900">
                <dt>Total</dt>
                <dd className="tabular-nums" data-testid="order-total">{formatMinor(order.totalMinor, order.currency)}</dd>
              </div>
              {order.refundedMinor > 0 && <Row label="Refunds recorded" value={formatMinor(order.refundedMinor, order.currency)} />}
            </dl>
          </Card>

          {(returns.length > 0) && (
            <Card>
              <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="orders">Returns</SectionTitle></div>
              <ul className="divide-y divide-graphite-200" data-testid="order-returns">
                {returns.map((r) => (
                  <ReturnCard key={r.id} r={r} storeId={store.id} currency={order.currency} timezone={tz} canManage={canReturns} canRefund={canRefundRole} />
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="billing">Refunds</SectionTitle></div>
            <div className="px-4 py-4 text-sm">
              {refunds.length === 0 ? (
                <p className="text-graphite-700">No refund has been recorded for this order.</p>
              ) : (
                <ul className="flex flex-col gap-2" data-testid="refund-list">
                  {refunds.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4">
                      <span>
                        <span className="font-medium tabular-nums text-graphite-900">{formatMinor(r.amountMinor, r.currency)}</span> recorded
                        <span className="block text-xs text-graphite-500">{r.note ?? REFUND_RECORDED_NOTE}</span>
                      </span>
                      <span className="text-xs text-graphite-500">{formatDateTime(r.createdAt, store.timezone)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-graphite-500">
                &quot;Recorded&quot; means written on the order. No payment provider that can send refunds is connected, so the money is always sent by you, outside DigiTechzo.
              </p>
              {canRefundRole && remainingPaid > 0 && (
                <details className="mt-3 rounded-md border border-graphite-200 p-3">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Record a part refund</summary>
                  <div className="mt-2">
                    <ActionForm action={partialRefundAction} testId="partial-refund-form" withKey resetOnSuccess>
                      <input type="hidden" name="storeId" value={store.id} />
                      <input type="hidden" name="orderId" value={order.id} />
                      <AField label={`Amount (${order.currency})`} name="amount" errorKey="amountMinor" inputMode="decimal" keep={false} hint={`Up to ${formatMinor(remainingPaid, order.currency)} is still paid on this order.`} />
                      <AField label="Note (optional)" name="note" maxLength={300} keep={false} />
                      <div><SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">I have refunded this amount: record it</SubmitButton></div>
                    </ActionForm>
                  </div>
                </details>
              )}
            </div>
          </Card>

          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="info">Team notes and tags</SectionTitle></div>
            <div className="flex flex-col gap-4 px-4 py-4 text-sm">
              <div className="flex flex-wrap gap-1.5" data-testid="order-tags">
                {order.tags.length === 0 ? <span className="text-graphite-500">No tags.</span> : order.tags.map((t) => <span key={t} className="rounded border border-graphite-300 bg-graphite-50 px-1.5 py-0.5 text-xs text-graphite-900">{t}</span>)}
              </div>
              {writable && (
                <ActionForm action={setOrderTagsAction} testId="tags-form">
                  <input type="hidden" name="storeId" value={store.id} />
                  <input type="hidden" name="orderId" value={order.id} />
                  <AField label="Tags" name="tags" defaultValue={order.tags.join(", ")} maxLength={300} hint="Separate with commas, for example gift, urgent. Up to 10. Only your team sees them." />
                  <div><SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">Save tags</SubmitButton></div>
                </ActionForm>
              )}
              {notes.length === 0 ? (
                <p className="text-graphite-500">No notes yet.</p>
              ) : (
                <ul className="flex flex-col gap-2" data-testid="order-notes">
                  {notes.map((n) => (
                    <li key={n.id} className="rounded-md border border-graphite-200 px-3 py-2">
                      <p className="whitespace-pre-line break-words text-graphite-900">{n.body}</p>
                      <p className="text-xs text-graphite-500">{formatDateTime(n.createdAt, store.timezone)}</p>
                    </li>
                  ))}
                </ul>
              )}
              {writable && (
                <ActionForm action={addOrderNoteAction} testId="note-form" resetOnSuccess>
                  <input type="hidden" name="storeId" value={store.id} />
                  <input type="hidden" name="orderId" value={order.id} />
                  <ATextarea label="Add a note" name="body" maxLength={500} hint="Only your team can see notes. The customer never does." />
                  <div><SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">Add note</SubmitButton></div>
                </ActionForm>
              )}
            </div>
          </Card>

          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="info">Timeline</SectionTitle></div>
            <ol className="divide-y divide-graphite-100" data-testid="order-timeline">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2.5 text-sm">
                  <span>
                    {eventText(e)}
                    {e.note && <span className="block text-xs text-graphite-500">{e.note}</span>}
                  </span>
                  <span className="text-xs text-graphite-500">
                    {e.actorType === "user" ? "Team member" : e.actorType === "buyer" ? "Customer" : "System"} · {formatDateTime(e.createdAt, store.timezone)}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="settings">Actions</SectionTitle></div>
            <div className="px-4 py-4">
              {writable ? (
                <OrderActions storeId={store.id} orderId={order.id} flags={flags} />
              ) : (
                <p className="text-sm text-graphite-700">Your role can view orders but not change them.</p>
              )}
            </div>
          </Card>
          {(order.status === "shipped" || order.status === "delivered") && (
            <Card>
              <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="orders">Tracking</SectionTitle></div>
              <div className="px-4 py-4 text-sm">
                <dl className="grid gap-3" data-testid="tracking-details">
                  <KeyValue label="Carrier">{order.carrier ?? "—"}</KeyValue>
                  <KeyValue label="Tracking number">{order.trackingNumber ?? "—"}</KeyValue>
                  <KeyValue label="Tracking link">
                    {order.trackingUrl ? <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" className="break-all text-accent-700 underline">{order.trackingUrl}</a> : "—"}
                  </KeyValue>
                </dl>
                {writable && (
                  <details className="mt-3 rounded-md border border-graphite-200 p-3">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-graphite-900 md:min-h-8">Change tracking details</summary>
                    <div className="mt-2">
                      <ActionForm action={updateTrackingAction} testId="tracking-form">
                        <input type="hidden" name="storeId" value={store.id} />
                        <input type="hidden" name="orderId" value={order.id} />
                        <AField label="Carrier" name="carrier" defaultValue={order.carrier ?? ""} maxLength={80} />
                        <AField label="Tracking number" name="trackingNumber" defaultValue={order.trackingNumber ?? ""} maxLength={80} />
                        <AField label="Tracking link" name="trackingUrl" type="url" defaultValue={order.trackingUrl ?? ""} maxLength={500} hint="Must start with https://" />
                        <div><SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">Save tracking</SubmitButton></div>
                      </ActionForm>
                    </div>
                  </details>
                )}
              </div>
            </Card>
          )}
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="customers">Customer</SectionTitle></div>
            <dl className="grid gap-3 px-4 py-4 text-sm">
              <KeyValue label="Name">{order.contactName}</KeyValue>
              <KeyValue label="Email"><span className="break-all">{order.contactEmail ?? "—"}</span></KeyValue>
              <KeyValue label="Phone">{order.contactPhone ?? "—"}</KeyValue>
              <KeyValue label="Ship to">
                <address className="not-italic">
                  {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
                  {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
                  {a.country}
                </address>
              </KeyValue>
            </dl>
          </Card>
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="billing">Payment</SectionTitle></div>
            <dl className="grid gap-3 px-4 py-4 text-sm">
              <KeyValue label="Method">{paymentMethodLabel[order.paymentMethod]}</KeyValue>
              <KeyValue label="State"><StatusBadge meta={paymentStatusMeta[order.paymentStatus]} /></KeyValue>
              {order.cancelReason && <KeyValue label="Cancel reason">{order.cancelReason}</KeyValue>}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-graphite-500">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
