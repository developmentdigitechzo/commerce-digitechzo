import Link from "next/link";
import type { StoreDashboard } from "@/server/modules/dashboard";
import { Card, EmptyState, ButtonLink, SectionTitle, TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { StatusGlyph } from "@/components/icons";
import { orderStatusMeta, paymentStatusMeta } from "@/lib/order-status";
import { formatDateTime, formatRelative } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { T } from "@/lib/dashboard-copy";
import { OrderBars } from "./bars";
import { PeriodStrip } from "./period-strip";

const STATUS_ORDER = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"] as const;

export function StoreDashboardView({ d }: { d: StoreDashboard }) {
  const { store } = d;
  const showChecklist = d.checklist !== null && d.checklist.done < d.checklist.total;
  return (
    <div className="flex flex-col gap-5">
      {/* Sales numbers first once orders exist; before that, setup is the next action so it leads. */}
      {showChecklist && !d.hasAnyOrders && <ChecklistCard d={d} />}
      {d.ordersAvailable ? <NativeSections d={d} /> : <ConnectedSections d={d} />}
      {showChecklist && d.hasAnyOrders && <ChecklistCard d={d} />}
      <p className="text-xs text-graphite-500" data-testid="dashboard-asof">
        As of {formatDateTime(d.now, store.timezone)}. {d.ordersAvailable && T.partialDay(store.timezone ?? "UTC")}
      </p>
    </div>
  );
}

function ChecklistCard({ d }: { d: StoreDashboard }) {
  const c = d.checklist!;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="check">{T.setup}</SectionTitle>
        <span className="text-xs tabular-nums text-graphite-500" data-testid="checklist-progress">
          {c.done} of {c.total} complete
        </span>
      </div>
      <ul className="divide-y divide-graphite-100">
        {c.items.map((i) => (
          <li key={i.key} className="flex min-h-11 items-center gap-2.5 px-4 py-2 text-sm">
            <span aria-hidden="true" className={i.state === "complete" ? "text-success-700" : i.state === "not_started" ? "text-warning-700" : "text-graphite-300"}>
              <StatusGlyph icon={i.state === "complete" ? "check" : i.state === "not_started" ? "circle" : "clock"} size="md" />
            </span>
            <span className="min-w-0 flex-1 text-graphite-900">{i.title}</span>
            <span className="text-xs text-graphite-500">{i.state === "complete" ? "Complete" : i.state === "not_started" ? "Not started" : "Planned"}</span>
          </li>
        ))}
      </ul>
      <div className="border-t border-graphite-200 px-4 py-3">
        <Link href={`/app/stores/${d.store.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline md:min-h-9">
          Continue setup
        </Link>
      </div>
    </Card>
  );
}

function NativeSections({ d }: { d: StoreDashboard }) {
  const b = d.orderBuckets!;
  const id = d.store.id;
  const ordersInRange = b.range.orders;
  return (
    <>
      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="orders">Orders and sales</SectionTitle>
        </div>
        {!d.hasAnyOrders ? (
          <div className="p-4">
            <EmptyState
              icon="orders"
              title={T.noOrdersTitle}
              body={T.noOrdersBody}
              action={
                d.store.status === "active" ? (
                  <ButtonLink href={`/app/stores/${id}/preview`} variant="secondary" target="_blank">Preview your store</ButtonLink>
                ) : (
                  <ButtonLink href={`/app/stores/${id}`} variant="secondary">Finish setup to start selling</ButtonLink>
                )
              }
            />
          </div>
        ) : (
          <>
            <PeriodStrip
              periods={[
                { id: "today", label: T.today, totals: b.today },
                { id: "7d", label: T.last7, totals: b.d7 },
                { id: "30d", label: T.last30, totals: b.d30 },
              ]}
            />
            <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">{T.definitions}</p>
          </>
        )}
      </Card>

      {d.hasAnyOrders && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="analytics">{T.ordersPerDay}</SectionTitle>
            <span className="text-xs text-graphite-500">{T.rangeLabel(d.range)}</span>
          </div>
          <div className="px-4 py-4">
            {ordersInRange === 0 ? (
              <p className="text-sm text-graphite-700" data-testid="range-empty">{T.noOrdersInRange}</p>
            ) : (
              <OrderBars points={b.daily} label={`${T.ordersPerDay}, ${T.rangeLabel(d.range).toLowerCase()}`} />
            )}
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {d.hasAnyOrders && <StatusCard d={d} />}
        {d.openPayments && <PaymentsCard d={d} />}
        {d.stock && <StockCard d={d} />}
        {d.topProducts && <TopProductsCard d={d} />}
      </div>

      {d.recentOrders.length > 0 && <RecentOrdersCard d={d} />}
    </>
  );
}

function StatusCard({ d }: { d: StoreDashboard }) {
  const by = new Map(d.statusCounts.map((s) => [s.status, s.count]));
  const total = d.statusCounts.reduce((s, r) => s + r.count, 0);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="orders">{T.ordersByStatus}</SectionTitle>
        <span className="text-xs text-graphite-500">{T.rangeLabel(d.range)}</span>
      </div>
      {total === 0 ? (
        <p className="px-4 py-4 text-sm text-graphite-700">{T.noOrdersInRange}</p>
      ) : (
        <ul className="divide-y divide-graphite-100" data-testid="status-counts">
          {STATUS_ORDER.map((s) => (
            <li key={s} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm">
              <StatusBadge meta={orderStatusMeta[s]} />
              <span className="tabular-nums text-graphite-900" data-testid={`status-${s}`}>{by.get(s) ?? 0}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PaymentsCard({ d }: { d: StoreDashboard }) {
  const p = d.openPayments!;
  const open = p.payOnDelivery + p.awaitingPayment;
  return (
    <Card>
      <div className="border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="billing">{T.payments}</SectionTitle>
      </div>
      {open === 0 ? (
        <p className="px-4 py-4 text-sm text-graphite-700" data-testid="payments-none">Nothing waiting. All open orders are paid or cancelled.</p>
      ) : (
        <dl className="divide-y divide-graphite-100" data-testid="payments-open">
          <div className="flex min-h-11 items-center justify-between px-4 py-2 text-sm">
            <dt className="text-graphite-700">{paymentStatusMeta.pay_on_delivery.label}</dt>
            <dd className="tabular-nums text-graphite-900" data-testid="open-cod">{p.payOnDelivery}</dd>
          </div>
          <div className="flex min-h-11 items-center justify-between px-4 py-2 text-sm">
            <dt className="text-graphite-700">{paymentStatusMeta.awaiting_payment.label}</dt>
            <dd className="tabular-nums text-graphite-900" data-testid="open-awaiting">{p.awaitingPayment}</dd>
          </div>
          {p.outstandingByCurrency?.map((c) => (
            <div key={c.currency} className="flex min-h-11 items-center justify-between px-4 py-2 text-sm">
              <dt className="text-graphite-700">To collect ({c.currency})</dt>
              <dd className="font-medium tabular-nums text-graphite-900">{formatMinor(c.minor, c.currency)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function StockCard({ d }: { d: StoreDashboard }) {
  const s = d.stock!;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="inventory">{T.stockAttention}</SectionTitle>
        <span className="text-xs text-graphite-500" data-testid="stock-counts">{s.out} out of stock · {s.low} low</span>
      </div>
      {s.items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-graphite-700" data-testid="stock-none">No tracked product is low or out of stock.</p>
      ) : (
        <>
          <ul className="divide-y divide-graphite-100" data-testid="stock-list">
            {s.items.map((i) => (
              <li key={i.variantId}>
                <Link href={`/app/stores/${d.store.id}/products/${i.productId}`} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-graphite-50">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-graphite-900">{i.productName}</span>
                    <span className="block truncate text-xs text-graphite-500">{i.title} · {i.sku}</span>
                  </span>
                  <span className={i.level === "out" ? "shrink-0 font-medium text-danger-700" : "shrink-0 font-medium text-warning-700"}>
                    {i.level === "out" ? "Out of stock" : `${i.onHand} left`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {s.out + s.low > s.items.length && (
            <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">Showing the {s.items.length} lowest of {s.out + s.low}.</p>
          )}
        </>
      )}
    </Card>
  );
}

function TopProductsCard({ d }: { d: StoreDashboard }) {
  const rows = d.topProducts!;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="products">{T.topProducts}</SectionTitle>
        <span className="text-xs text-graphite-500">{T.rangeLabel(d.range)}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-graphite-700">{T.noOrdersInRange}</p>
      ) : (
        <ol className="divide-y divide-graphite-100" data-testid="top-products">
          {rows.map((r, i) => (
            <li key={r.productId} className="flex min-h-11 items-center gap-3 px-4 py-2 text-sm">
              <span className="w-5 text-xs tabular-nums text-graphite-500">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-graphite-900">{r.name}</span>
              <span className="shrink-0 tabular-nums text-graphite-700">{r.units} {r.units === 1 ? "unit" : "units"}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">{T.topProductsHint}</p>
    </Card>
  );
}

function RecentOrdersCard({ d }: { d: StoreDashboard }) {
  const tz = d.store.timezone;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="orders">{T.recentOrders}</SectionTitle>
        <Link href={`/app/stores/${d.store.id}/orders`} className="inline-flex min-h-11 items-center text-sm font-medium text-accent-700 hover:underline md:min-h-9">
          All orders
        </Link>
      </div>
      <ul className="divide-y divide-graphite-200 md:hidden" data-testid="recent-orders">
        {d.recentOrders.map((o) => (
          <li key={o.id}>
            <Link href={`/app/stores/${d.store.id}/orders/${o.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-graphite-50">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-navy-900">#{o.orderNumber} · {o.contactName}</span>
                <span className="block text-xs text-graphite-500">{formatRelative(o.placedAt, d.now)}</span>
              </span>
              <span className="shrink-0 text-right">
                {o.totalMinor !== null && <span className="block text-sm font-medium tabular-nums">{formatMinor(o.totalMinor, o.currency)}</span>}
                <StatusBadge meta={orderStatusMeta[o.status]} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <TableWrap className="hidden md:block">
        <table className={tableClass}>
          <thead className={theadClass}>
            <tr>
              <th scope="col" className={thClass}>Order</th>
              <th scope="col" className={thClass}>Customer</th>
              <th scope="col" className={thClass}>Placed</th>
              <th scope="col" className={thClass}>Status</th>
              <th scope="col" className={thClass}>Payment</th>
              {d.financial && <th scope="col" className={`${thClass} text-right`}>Total</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-graphite-200">
            {d.recentOrders.map((o) => (
              <tr key={o.id}>
                <td className={tdClass}>
                  <Link href={`/app/stores/${d.store.id}/orders/${o.id}`} className="font-medium text-accent-700 hover:underline">#{o.orderNumber}</Link>
                </td>
                <td className={tdClass}>{o.contactName}</td>
                <td className={`${tdClass} whitespace-nowrap text-graphite-700`} title={formatDateTime(o.placedAt, tz)}>{formatRelative(o.placedAt, d.now)}</td>
                <td className={tdClass}><StatusBadge meta={orderStatusMeta[o.status]} /></td>
                <td className={tdClass}><StatusBadge meta={paymentStatusMeta[o.paymentStatus]} /></td>
                {d.financial && <td className={`${tdClass} text-right tabular-nums`}>{o.totalMinor !== null && formatMinor(o.totalMinor, o.currency)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

function ConnectedSections({ d }: { d: StoreDashboard }) {
  const h = d.eventHealth;
  return (
    <>
      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="orders">Orders and sales</SectionTitle>
        </div>
        <p className="px-4 py-4 text-sm text-graphite-700" data-testid="connected-no-orders">{T.connectedNoOrders}</p>
      </Card>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="integrations">{T.eventIntake}</SectionTitle>
          <span className="text-xs text-graphite-500">{T.rangeLabel(d.range)}</span>
        </div>
        {h === null ? (
          <p className="px-4 py-4 text-sm text-graphite-700">Your role cannot view website events.</p>
        ) : h.lastEventAt === null ? (
          <div className="p-4">
            <EmptyState icon="integrations" title={T.noDataYet} body="No event has arrived from this website yet." action={<ButtonLink href="/app/developers" variant="secondary">See how to send a test event</ButtonLink>} />
          </div>
        ) : (
          <>
            <dl className="grid gap-4 px-4 py-3 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-graphite-500">Last event</dt>
                <dd className="mt-0.5 text-sm text-graphite-900" data-testid="last-event" title={formatDateTime(h.lastEventAt, d.store.timezone)}>{formatRelative(h.lastEventAt, d.now)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-graphite-500">Events in range</dt>
                <dd className="mt-0.5 text-sm tabular-nums text-graphite-900" data-testid="events-total">{h.totalInWindow}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-graphite-500">Processing</dt>
                <dd className="mt-0.5 text-sm text-graphite-900">
                  {h.byStatus.length === 0 ? "None in range" : h.byStatus.map((s) => `${s.status} ${s.count}`).join(", ")}
                </dd>
              </div>
            </dl>
            {h.byType.length > 0 && (
              <ul className="divide-y divide-graphite-100 border-t border-graphite-200" data-testid="events-by-type">
                {h.byType.map((t) => (
                  <li key={t.name} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-sm">
                    <span className="min-w-0 truncate font-mono text-xs text-graphite-900">{t.name}</span>
                    <span className="tabular-nums text-graphite-700">{t.count}</span>
                  </li>
                ))}
              </ul>
            )}
            {h.truncated && <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">Showing the most frequent event types only.</p>}
            {h.totalInWindow === 0 && <p className="border-t border-graphite-200 px-4 py-2 text-xs text-graphite-500">No events in this range. The last one arrived earlier.</p>}
          </>
        )}
      </Card>
    </>
  );
}
