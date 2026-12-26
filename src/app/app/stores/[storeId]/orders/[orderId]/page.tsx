import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getOrder } from "@/server/modules/orders";
import { getCancelRequestForOrder } from "@/server/modules/buyer-account";
import { canTransition, orderTransitions } from "@/server/modules/state-machines";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, EmptyState, KeyValue, PageHeader, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { OrderRoad } from "@/components/commerce/journey";
import { Face, Fold, Panel, ProductPicture } from "@/components/commerce/pieces";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { orderStatusMeta, paymentMethodLabel, paymentStatusMeta } from "@/lib/status";
import { OrderActions, type OrderActionFlags } from "./order-actions";
import { addOrderNoteAction, partialRefundAction, setOrderTagsAction, updateTrackingAction } from "@/server/actions/commerce";
import { orderTaxSummary } from "@/server/modules/orders";
import { REFUND_RECORDED_NOTE } from "@/server/modules/order-refunds";
import { AField, ATextarea, ActionForm } from "@/components/commerce/action-form";
import { PICKUP_ADDRESS_LINE, PICKUP_STATUS_TEXT, isPickup, orderBadge } from "@/lib/pickup-words";
import { SubmitButton } from "@/components/submit-button";
import { ReturnCard } from "../../returns/return-card";

export const metadata = { title: "Order" };

const NEXT = {
  placed: { to: "confirmed", label: "Confirm order" },
  confirmed: { to: "packed", label: "Mark as packed" },
  packed: { to: "shipped", label: "Mark as shipped" },
  shipped: { to: "delivered", label: "Mark as delivered" },
} as const;

const PICKUP_NEXT: Record<string, string | undefined> = { shipped: "Mark as ready to collect", delivered: "Mark as collected" };

const EVENT_ICON: Record<string, IconName> = {
  placed: "orders",
  cancelled: "error",
  status_changed: "shipping",
  payment_changed: "billing",
  payment_rejected: "warning",
  refund_recorded: "retry",
  return_updated: "retry",
  invoice_issued: "billing",
  tracking_updated: "globe",
};

const eventText = (pickup: boolean, e: { type: string; fromStatus: string | null; toStatus: string | null; paymentFrom: string | null; paymentTo: string | null }) => {
  if (e.type === "placed") return "Order placed";
  if (e.type === "cancelled") return "Order cancelled";
  if (e.type === "status_changed") {
    const word = (s: string | null) => (s && pickup ? PICKUP_STATUS_TEXT[s]?.toLowerCase() : undefined) ?? s ?? "?";
    return `Status: ${word(e.fromStatus)} → ${word(e.toStatus)}`;
  }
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
  const pickup = isPickup(order);
  const flags: OrderActionFlags = {
    pickup,
    next: next && !unpaidOnline ? { to: next.to, label: (pickup ? PICKUP_NEXT[next.to] : undefined) ?? next.label } : null,
    nextBlockedReason:
      next && unpaidOnline ? "Waiting for the online payment to be confirmed. The order can move forward once it is paid." : null,
    canCancel: canTransition(orderTransitions, order.status, "cancelled"),
    canMarkCash:
      order.paymentMethod === "cod" &&
      order.paymentStatus === "pay_on_delivery" &&
      (order.status === "shipped" || order.status === "delivered" || (order.source === "manual" && order.status !== "cancelled")),
    cashHint:
      order.paymentMethod === "cod" && order.paymentStatus === "pay_on_delivery" && order.source !== "manual" && order.status !== "cancelled" && order.status !== "shipped" && order.status !== "delivered"
        ? pickup
          ? "Cash can be marked as collected once the order is ready to collect."
          : "Cash can be marked as collected once the order has shipped."
        : null,
    canRefund: order.paymentStatus === "paid" && canRefundRole,
  };
  const a = order.shippingAddress;
  const statusMeta = orderBadge(order, orderStatusMeta);
  // Older orders and phone orders can be pickups that still carry a real address: never hide it from staff.
  const showAddress = !pickup || a.line1 !== PICKUP_ADDRESS_LINE;

  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title={
          <span className="flex flex-wrap items-center gap-2" data-testid="order-title">
            Order #{order.orderNumber}
            <StatusBadge meta={statusMeta} />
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
      <div className="hue-coral flex flex-col gap-5">
        <section aria-labelledby="road-title" className="grid overflow-hidden rounded-[var(--radius-panel)] bg-navy-900 lg:grid-cols-[1fr_22rem]">
          <div className="flex flex-col justify-center gap-5 px-2 pb-5 pt-5 sm:px-6">
            <h2 id="road-title" className="px-2 text-lg font-bold tracking-tight text-white sm:px-0">Where it is now</h2>
            <OrderRoad status={order.status} source={order.source} pickup={pickup} size="lg" />
          </div>
          <div className="m-2 rounded-[1.5rem] bg-white p-4 shadow-e1 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 font-bold text-navy-900"><Icon name="bolt" className="text-hue-ink" /> Actions</h2>
            {writable ? (
              <OrderActions storeId={store.id} orderId={order.id} flags={flags} />
            ) : (
              <p className="text-sm text-graphite-700">Your role can view orders but not change them.</p>
            )}
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-[1fr_20rem] lg:items-start">
          <div className="flex min-w-0 flex-col gap-5">
            <Panel title="Items" icon="orders" aside={`${items.reduce((n, i) => n + i.quantity, 0)} in the bag`}>
              <ul className="stagger flex flex-col gap-3" data-testid="order-items-table">
                {items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 text-sm">
                    <span className="relative shrink-0">
                      <ProductPicture name={i.productName} className="h-16 w-16 rounded-2xl" />
                      <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-navy-900 px-1.5 text-xs font-bold text-white tabular">{i.quantity}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold text-navy-900">{i.productName}</span>
                      <span className="block break-words text-xs text-graphite-600">{i.variantTitle} · <span className="font-mono">{i.variantSku}</span></span>
                      <span className="block text-xs text-graphite-700 tabular">{formatMinor(i.unitPriceMinor, order.currency)} × {i.quantity}</span>
                    </span>
                    <span className="shrink-0 font-bold text-navy-900 tabular">{formatMinor(i.lineTotalMinor, order.currency)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-5 flex flex-col gap-2 rounded-2xl bg-graphite-50 p-4 text-sm">
                <Row label="Subtotal" value={formatMinor(order.subtotalMinor, order.currency)} />
                {order.discountMinor > 0 && <Row label={order.discountCode ? `Discount (${order.discountCode})` : "Discount"} value={`− ${formatMinor(order.discountMinor, order.currency)}`} />}
                <Row label={order.shippingMethod ? `Shipping (${order.shippingMethod.name})` : "Shipping"} value={formatMinor(order.shippingMinor - order.codFeeMinor, order.currency)} />
                {order.codFeeMinor > 0 && <Row label="Cash on delivery fee" value={formatMinor(order.codFeeMinor, order.currency)} />}
                {taxSummary.length === 0 && <Row label="Tax" value={formatMinor(0, order.currency)} />}
                {taxSummary.map((t) => (
                  <Row key={`${t.label}-${t.ratePpm}`} label={`${t.label} ${Number((t.ratePpm / 10_000).toFixed(3))}%${order.taxInclusive ? " (included)" : ""}`} value={formatMinor(t.amountMinor, order.currency)} />
                ))}
                <div className="mt-1 flex items-baseline justify-between border-t-2 border-dashed border-graphite-300 pt-3 text-navy-900">
                  <dt className="font-bold">Total</dt>
                  <dd className="text-2xl font-extrabold tracking-[-0.03em] tabular" data-testid="order-total">{formatMinor(order.totalMinor, order.currency)}</dd>
                </div>
                {order.refundedMinor > 0 && <Row label="Refunds recorded" value={formatMinor(order.refundedMinor, order.currency)} />}
              </dl>
            </Panel>

            {returns.length > 0 && (
              <Panel title="Returns" icon="retry">
                <ul className="flex flex-col gap-3" data-testid="order-returns">
                  {returns.map((r) => (
                    <ReturnCard key={r.id} r={r} storeId={store.id} currency={order.currency} timezone={tz} canManage={canReturns} canRefund={canRefundRole} />
                  ))}
                </ul>
              </Panel>
            )}

            <Panel title="Timeline" icon="pending">
              <ol className="relative flex flex-col gap-4 before:absolute before:bottom-4 before:left-[1.0625rem] before:top-4 before:w-0.5 before:bg-graphite-200" data-testid="order-timeline">
                {events.map((e) => (
                  <li key={e.id} className="relative flex gap-3 text-sm">
                    <span className="z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hue-soft text-hue-ink ring-4 ring-white"><Icon name={EVENT_ICON[e.type] ?? "info"} size="sm" /></span>
                    <span className="min-w-0 flex-1 pt-0.5">
                      <span className="block break-words font-semibold text-navy-900">{eventText(pickup, e)}</span>
                      {e.note && <span className="block break-words text-xs text-graphite-700">{e.note}</span>}
                      <span className="block text-xs text-graphite-600">
                        {e.actorType === "user" ? "Team member" : e.actorType === "buyer" ? "Customer" : "System"} · {formatDateTime(e.createdAt, store.timezone)}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            </Panel>

            <Panel title="Refunds" icon="billing">
              <div className="text-sm">
                {refunds.length === 0 ? (
                  <p className="text-graphite-700">No refund has been recorded for this order.</p>
                ) : (
                  <ul className="flex flex-col gap-2" data-testid="refund-list">
                    {refunds.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 rounded-2xl bg-graphite-50 px-4 py-3">
                        <span className="min-w-0">
                          <span className="text-lg font-extrabold tracking-tight text-navy-900 tabular">{formatMinor(r.amountMinor, r.currency)}</span> recorded
                          <span className="block break-words text-xs text-graphite-700">{r.note ?? REFUND_RECORDED_NOTE}</span>
                        </span>
                        <span className="text-xs text-graphite-600">{formatDateTime(r.createdAt, store.timezone)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-graphite-600">
                  &quot;Recorded&quot; means written on the order. No payment provider that can send refunds is connected, so the money is always sent by you, outside DigiTechzo.
                </p>
                {canRefundRole && remainingPaid > 0 && (
                  <Fold summary="Record a part refund" icon="billing" className="mt-3">
                    <ActionForm action={partialRefundAction} testId="partial-refund-form" withKey>
                      <input type="hidden" name="storeId" value={store.id} />
                      <input type="hidden" name="orderId" value={order.id} />
                      <AField label={`Amount (${order.currency})`} name="amount" inputMode="decimal" keep={false} hint={`Up to ${formatMinor(remainingPaid, order.currency)} is still paid on this order.`} />
                      <AField label="Note (optional)" name="note" maxLength={300} keep={false} />
                      <div><SubmitButton variant="secondary" pendingLabel="Saving…">I have refunded this amount: record it</SubmitButton></div>
                    </ActionForm>
                  </Fold>
                )}
              </div>
            </Panel>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <section className="overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white text-sm shadow-e1">
              <div className="flex items-center gap-3 px-4 pt-4 sm:px-5">
                <Face name={order.contactName} className="h-14 w-14" />
                <div className="min-w-0">
                  <h2 className="text-xs font-semibold text-hue-ink">Customer</h2>
                  <p className="break-words text-lg font-bold leading-6 text-navy-900">{order.contactName}</p>
                </div>
              </div>
              <dl className="grid gap-3 p-4 sm:px-5">
                <KeyValue label="Email"><span className="break-all">{order.contactEmail ?? "—"}</span></KeyValue>
                <KeyValue label="Phone">{order.contactPhone ?? "—"}</KeyValue>
                <KeyValue label={pickup ? "Pickup" : "Ship to"}>
                  {pickup && <p>The customer collects this order from the store.</p>}
                  {showAddress && (
                  <address className="not-italic">
                    {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
                    {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
                    {a.country}
                  </address>
                  )}
                </KeyValue>
              </dl>
            </section>

            {!pickup && (order.status === "shipped" || order.status === "delivered") && (
              <Panel title="Tracking" icon="shipping" hue="hue-sky">
                <dl className="grid gap-3 text-sm" data-testid="tracking-details">
                  <KeyValue label="Carrier">{order.carrier ?? "—"}</KeyValue>
                  <KeyValue label="Tracking number">{order.trackingNumber ?? "—"}</KeyValue>
                  <KeyValue label="Tracking link">
                    {order.trackingUrl ? <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" className="break-all text-accent-700 underline">{order.trackingUrl}</a> : "—"}
                  </KeyValue>
                </dl>
                {writable && (
                  <Fold summary="Change tracking details" icon="settings" className="mt-3">
                    <ActionForm action={updateTrackingAction} testId="tracking-form">
                      <input type="hidden" name="storeId" value={store.id} />
                      <input type="hidden" name="orderId" value={order.id} />
                      <AField label="Carrier" name="carrier" defaultValue={order.carrier ?? ""} maxLength={80} />
                      <AField label="Tracking number" name="trackingNumber" defaultValue={order.trackingNumber ?? ""} maxLength={80} />
                      <AField label="Tracking link" name="trackingUrl" type="url" defaultValue={order.trackingUrl ?? ""} maxLength={500} hint="Must start with https://" />
                      <div><SubmitButton variant="secondary" pendingLabel="Saving…">Save tracking</SubmitButton></div>
                    </ActionForm>
                  </Fold>
                )}
              </Panel>
            )}

            <Panel title="Payment" icon="billing" hue="hue-green">
              <dl className="grid gap-3 text-sm">
                <KeyValue label="Method">{paymentMethodLabel[order.paymentMethod]}</KeyValue>
                <KeyValue label="State"><StatusBadge meta={paymentStatusMeta[order.paymentStatus]} /></KeyValue>
                {order.cancelReason && <KeyValue label="Cancel reason">{order.cancelReason}</KeyValue>}
              </dl>
            </Panel>

            <Panel title="Team notes and tags" icon="messages" hue="hue-marigold">
              <div className="flex flex-col gap-3 text-sm">
                <div className="flex flex-wrap gap-1.5" data-testid="order-tags">
                  {order.tags.length === 0 ? <span className="text-graphite-700">No tags.</span> : order.tags.map((t) => <span key={t} className="max-w-full break-words rounded-full bg-hue-soft px-3 py-1 text-xs font-semibold text-hue-ink">{t}</span>)}
                </div>
                {notes.length === 0 ? (
                  <p className="text-graphite-700">No notes yet.</p>
                ) : (
                  <ul className="flex flex-col gap-2.5" data-testid="order-notes">
                    {notes.map((n, i) => (
                      <li key={n.id} className={cx("rounded-2xl rounded-bl-md bg-hue-soft px-3.5 py-2.5", i % 2 === 1 && "rounded-bl-2xl rounded-br-md")}>
                        <p className="whitespace-pre-line break-words text-navy-900">{n.body}</p>
                        <p className="mt-0.5 text-xs text-graphite-700">{formatDateTime(n.createdAt, store.timezone)}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {writable && (
                  <ActionForm action={addOrderNoteAction} testId="note-form" className="flex flex-col gap-3">
                    <input type="hidden" name="storeId" value={store.id} />
                    <input type="hidden" name="orderId" value={order.id} />
                    <ATextarea label="Add a note" name="body" rows={2} maxLength={500} hint="Only your team can see notes. The customer never does." />
                    <div><SubmitButton variant="secondary" pendingLabel="Saving…">Add note</SubmitButton></div>
                  </ActionForm>
                )}
                {writable && (
                  <Fold summary="Edit tags" icon="categories">
                    <ActionForm action={setOrderTagsAction} testId="tags-form">
                      <input type="hidden" name="storeId" value={store.id} />
                      <input type="hidden" name="orderId" value={order.id} />
                      <AField label="Tags" name="tags" defaultValue={order.tags.join(", ")} maxLength={300} hint="Separate with commas, for example gift, urgent. Up to 10. Only your team sees them." />
                      <div><SubmitButton variant="secondary" pendingLabel="Saving…">Save tags</SubmitButton></div>
                    </ActionForm>
                  </Fold>
                )}
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="min-w-0 text-graphite-700">{label}</dt>
      <dd className="shrink-0 font-medium text-navy-900 tabular">{value}</dd>
    </div>
  );
}
