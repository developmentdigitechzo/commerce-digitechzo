import Link from "@/components/link";
import type { StoreDashboard } from "@/server/modules/dashboard";
import { ButtonLink, Card, EmptyState, cx } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { BlockTitle, Face, HuePanel, RankBars } from "@/components/living/pieces";
import { JourneyStrip } from "@/components/living/journey";
import s from "@/components/living/living.module.css";
import { orderBadge } from "@/lib/pickup-words";
import { orderStatusMeta, paymentStatusMeta } from "@/lib/order-status";
import { formatDateTime, formatRelative } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { hueClass, type Hue } from "@/lib/page-look";
import { T } from "@/lib/dashboard-copy";
import { OrderBars } from "./bars";
import { PeriodStrip } from "./period-strip";

export function StoreDashboardView({ d }: { d: StoreDashboard }) {
  const { store } = d;
  const showChecklist = d.checklist !== null && d.checklist.done < d.checklist.total;
  return (
    <div className="flex flex-col gap-8">
      {/* Sales numbers first once orders exist; before that, setup is the next action so it leads. */}
      {showChecklist && !d.hasAnyOrders && <SetupStrip d={d} />}
      {d.ordersAvailable ? <NativeSections d={d} /> : <ConnectedSections d={d} />}
      {showChecklist && d.hasAnyOrders && <SetupStrip d={d} />}
      <p className="text-xs text-graphite-600" data-testid="dashboard-asof">
        As of {formatDateTime(d.now, store.timezone)}. {d.ordersAvailable && T.partialDay(store.timezone ?? "UTC")}
      </p>
    </div>
  );
}

function SetupStrip({ d }: { d: StoreDashboard }) {
  const c = d.checklist!;
  return (
    <HuePanel hue="pink">
      <BlockTitle
        title={T.setup}
        end={
          <span className="tabular rounded-full bg-white px-3 py-1 text-[0.8125rem] font-semibold text-hue-ink" data-testid="checklist-progress">
            {c.done} of {c.total} complete
          </span>
        }
      />
      <JourneyStrip items={c.items} />
      <Link href={`/app/stores/${d.store.id}`} className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-hue-ink hover:underline md:min-h-9">
        Continue setup <Icon name="next" size="sm" />
      </Link>
    </HuePanel>
  );
}

function NativeSections({ d }: { d: StoreDashboard }) {
  const b = d.orderBuckets!;
  const id = d.store.id;
  const range = T.rangeLabel(d.range);
  return (
    <>
      <section aria-label="Orders and sales">
        {!d.hasAnyOrders ? (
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
        ) : (
          <>
            <PeriodStrip
              periods={[
                { id: "today", label: T.today, totals: b.today },
                { id: "7d", label: T.last7, totals: b.d7 },
                { id: "30d", label: T.last30, totals: b.d30 },
              ]}
            />
            <p className="mt-3 text-xs leading-5 text-graphite-600">{T.definitions}</p>
          </>
        )}
      </section>

      {d.hasAnyOrders && (
        <HuePanel hue="green" className="sm:p-6">
          <BlockTitle title={T.ordersPerDay} hint={range} />
          {b.range.orders === 0 ? (
            <div className="flex items-center gap-4">
              <Scene name="money" className="w-24 shrink-0" />
              <p className="text-sm font-medium text-graphite-700" data-testid="range-empty">{T.noOrdersInRange}</p>
            </div>
          ) : (
            <OrderBars points={b.daily} label={`${T.ordersPerDay}, ${range.toLowerCase()}`} />
          )}
        </HuePanel>
      )}

      {d.hasAnyOrders && <Pipeline d={d} range={range} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        {d.topProducts && <BestSellers d={d} range={range} />}
        <div className="grid gap-4">
          {d.openPayments && <Wallet d={d} />}
          {d.stock && <Shelf d={d} />}
        </div>
      </div>

      {d.recentOrders.length > 0 && <Receipts d={d} />}
    </>
  );
}

const LINE: { status: keyof typeof orderStatusMeta; hue: Hue; icon: IconName }[] = [
  { status: "placed", hue: "coral", icon: "orders" },
  { status: "confirmed", hue: "marigold", icon: "check" },
  { status: "packed", hue: "violet", icon: "products" },
  { status: "shipped", hue: "sky", icon: "shipping" },
  { status: "delivered", hue: "green", icon: "home" },
];

/** Orders on a moving belt, from placed to delivered. Counts are the saved status today. */
function Pipeline({ d, range }: { d: StoreDashboard; range: string }) {
  const by = new Map(d.statusCounts.map((x) => [x.status, x.count]));
  const total = d.statusCounts.reduce((n, r) => n + r.count, 0);
  const cancelled = by.get("cancelled") ?? 0;
  return (
    <section>
      <BlockTitle title={T.ordersByStatus} hint={range} />
      {total === 0 ? (
        <p className="text-sm text-graphite-700">{T.noOrdersInRange}</p>
      ) : (
        <Card className="overflow-hidden px-2 pb-4 pt-5 sm:px-5">
          <ul className="relative flex" data-testid="status-counts">
            <li aria-hidden="true" className={cx(s.belt, "absolute inset-x-[10%] top-[1.625rem] h-1 text-graphite-300 sm:top-[2.125rem]")} />
            {LINE.map((l, i) => {
              const n = by.get(l.status) ?? 0;
              return (
                <li key={l.status} className={cx(hueClass[l.hue], "relative flex min-w-0 flex-1 flex-col items-center gap-2")}>
                  <Link
                    href={`/app/stores/${d.store.id}/orders?status=${l.status}`}
                    aria-label={`${orderStatusMeta[l.status].label}: ${n}. Open these orders`}
                    className="group/stop flex flex-col items-center gap-2 rounded-2xl"
                  >
                    <span
                      style={{ animationDelay: `${i * 90}ms` }}
                      className={cx(
                        "flex h-14 w-14 animate-pop items-center justify-center rounded-full border-4 border-white transition-transform duration-300 ease-spring group-hover/stop:scale-110 group-active/stop:scale-90 sm:h-[4.5rem] sm:w-[4.5rem]",
                        n > 0 ? "bg-hue-soft ring-2 ring-hue" : "bg-graphite-100",
                      )}
                    >
                      <span className={cx("tabular text-2xl font-bold tracking-[-0.04em] sm:text-[1.75rem]", n > 0 ? "text-hue-ink" : "text-graphite-600")} data-testid={`status-${l.status}`}>{n}</span>
                    </span>
                    <span className="flex flex-col items-center gap-0.5 text-center text-[0.6875rem] font-semibold leading-4 text-navy-900 sm:flex-row sm:gap-1 sm:text-[0.8125rem]">
                      <Icon name={l.icon} size="sm" className="hidden text-hue-ink sm:block" />
                      {orderStatusMeta[l.status].label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-center text-[0.8125rem] text-graphite-600">
            <span className="tabular font-semibold" data-testid="status-cancelled">{cancelled}</span> cancelled
          </p>
        </Card>
      )}
    </section>
  );
}

function Wallet({ d }: { d: StoreDashboard }) {
  const p = d.openPayments!;
  const open = p.payOnDelivery + p.awaitingPayment;
  return (
    <HuePanel hue="green">
      <span id="payments" className="absolute -top-24" />
      <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">{T.payments}</h2>
      {open === 0 ? (
        <p className="mt-1 text-sm text-graphite-700" data-testid="payments-none">Nothing waiting. All open orders are paid or cancelled.</p>
      ) : (
        <dl data-testid="payments-open">
          {p.outstandingByCurrency?.map((c) => (
            <div key={c.currency} className="mt-1">
              <dt className="text-[0.8125rem] font-semibold text-hue-ink">To collect ({c.currency})</dt>
              <dd className="tabular break-words text-[2rem] font-bold leading-10 tracking-[-0.04em] text-navy-900">{formatMinor(c.minor, c.currency)}</dd>
            </div>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="flex flex-col-reverse justify-end rounded-2xl bg-white px-3.5 py-2.5">
              <dt className="text-[0.8125rem] leading-5 text-graphite-700">{paymentStatusMeta.pay_on_delivery.label}</dt>
              <dd className="tabular text-2xl font-bold leading-8 text-navy-900" data-testid="open-cod">{p.payOnDelivery}</dd>
            </div>
            <div className="flex flex-col-reverse justify-end rounded-2xl bg-white px-3.5 py-2.5">
              <dt className="text-[0.8125rem] leading-5 text-graphite-700">{paymentStatusMeta.awaiting_payment.label}</dt>
              <dd className="tabular text-2xl font-bold leading-8 text-navy-900" data-testid="open-awaiting">{p.awaitingPayment}</dd>
            </div>
          </div>
        </dl>
      )}
    </HuePanel>
  );
}

/** Low stock as jars that are nearly empty. */
function Shelf({ d }: { d: StoreDashboard }) {
  const st = d.stock!;
  return (
    <HuePanel hue="marigold">
      <span id="stock" className="absolute -top-24" />
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">{T.stockAttention}</h2>
        <span className="text-[0.8125rem] font-semibold text-hue-ink" data-testid="stock-counts">{st.out} out of stock · {st.low} low</span>
      </div>
      {st.items.length === 0 ? (
        <div className="flex items-center gap-3">
          <Scene name="products" className="w-24 shrink-0" />
          <p className="text-sm text-graphite-700" data-testid="stock-none">No tracked product is low or out of stock.</p>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-2" data-testid="stock-list">
            {st.items.map((i) => (
              <li key={i.variantId}>
                <Link href={`/app/stores/${d.store.id}/products/${i.productId}`} className="flex min-h-14 items-center gap-3 rounded-2xl bg-white px-3 py-2 text-sm transition-transform duration-200 ease-spring hover:translate-x-1 active:scale-[0.98]">
                  <span aria-hidden="true" className={cx("relative h-10 w-8 shrink-0 overflow-hidden rounded-b-xl rounded-t-md border-2", i.level === "out" ? "border-danger-700/50" : "border-hue")}>
                    {i.level !== "out" && <span className="absolute inset-x-0 bottom-0 h-1/4 origin-bottom animate-grow bg-hue" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-navy-900">{i.productName}</span>
                    <span className="block truncate text-xs text-graphite-600">{i.title} · {i.sku}</span>
                  </span>
                  <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-xs font-bold", i.level === "out" ? "bg-danger-50 text-danger-700" : "bg-warning-50 text-warning-700")}>
                    {i.level === "out" ? "Out of stock" : `${i.onHand} left`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {st.out + st.low > st.items.length && <p className="mt-2 text-xs text-graphite-700">Showing the {st.items.length} lowest of {st.out + st.low}.</p>}
        </>
      )}
    </HuePanel>
  );
}

const RANK_HUES: Hue[] = ["coral", "marigold", "violet", "sky", "pink"];

function BestSellers({ d, range }: { d: StoreDashboard; range: string }) {
  const rows = d.topProducts!;
  return (
    <Card className="p-4 sm:p-5">
      <BlockTitle title={T.topProducts} hint={range} />
      {rows.length === 0 ? (
        <p className="text-sm text-graphite-700">{T.noOrdersInRange}</p>
      ) : (
        <RankBars
          testId="top-products"
          rows={rows.map((r, i) => ({
            key: r.productId,
            hue: RANK_HUES[i % RANK_HUES.length],
            value: r.units,
            text: `${r.units} ${r.units === 1 ? "unit" : "units"}`,
            label: (
              <span className="inline-flex max-w-full items-center gap-2">
                <span aria-hidden="true" className="tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-hue-soft text-xs font-bold text-hue-ink">{i + 1}</span>
                <span className="truncate">{r.name}</span>
              </span>
            ),
          }))}
        />
      )}
      <p className="mt-4 text-xs text-graphite-600">{T.topProductsHint}</p>
    </Card>
  );
}

function Receipts({ d }: { d: StoreDashboard }) {
  const tz = d.store.timezone;
  return (
    <section>
      <BlockTitle
        title={T.recentOrders}
        end={
          <Link href={`/app/stores/${d.store.id}/orders`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent-700 hover:underline md:min-h-9">
            All orders <Icon name="next" size="sm" />
          </Link>
        }
      />
      <ul className="stagger grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="recent-orders">
        {d.recentOrders.map((o) => (
          <li key={o.id}>
            <Link
              href={`/app/stores/${d.store.id}/orders/${o.id}`}
              className="flex h-full items-center gap-3 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-3.5 shadow-e1 transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1 hover:shadow-e2 active:scale-[0.97]"
            >
              <Face seed={o.contactName} className="h-12 w-12" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[0.9375rem] font-bold text-navy-900">{o.contactName}</span>
                  {o.totalMinor !== null && <span className="tabular shrink-0 text-[0.9375rem] font-bold text-navy-900">{formatMinor(o.totalMinor, o.currency)}</span>}
                </span>
                <span className="mb-1.5 block text-xs text-graphite-600" title={formatDateTime(o.placedAt, tz)}>#{o.orderNumber} · {formatRelative(o.placedAt, d.now)}</span>
                <span className="flex flex-wrap gap-1">
                  <StatusBadge meta={orderBadge(o, orderStatusMeta)} />
                  <StatusBadge meta={paymentStatusMeta[o.paymentStatus]} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ConnectedSections({ d }: { d: StoreDashboard }) {
  const h = d.eventHealth;
  return (
    <>
      <HuePanel hue="violet">
        <div className="flex items-center gap-4">
          <Scene name="connect" className="w-24 shrink-0 sm:w-32" />
          <p className="text-sm font-medium leading-6 text-graphite-700 sm:text-[0.9375rem]" data-testid="connected-no-orders">{T.connectedNoOrders}</p>
        </div>
      </HuePanel>
      <section>
        <BlockTitle title={T.eventIntake} hint={T.rangeLabel(d.range)} />
        {h === null ? (
          <p className="text-sm text-graphite-700">Your role cannot view website events.</p>
        ) : h.lastEventAt === null ? (
          <EmptyState icon="integrations" title={T.noDataYet} body="No event has arrived from this website yet." action={<ButtonLink href="/app/developers" variant="secondary">See how to send a test event</ButtonLink>} />
        ) : (
          <>
            <dl className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Tile hue="violet" label="Events in range"><span data-testid="events-total">{h.totalInWindow}</span></Tile>
              <Tile hue="sky" label="Last event" small><span data-testid="last-event" title={formatDateTime(h.lastEventAt, d.store.timezone)}>{formatRelative(h.lastEventAt, d.now)}</span></Tile>
              <Tile hue="green" label="Processing" small className="col-span-2 sm:col-span-1">
                {h.byStatus.length === 0 ? "None in range" : h.byStatus.map((x) => `${x.status} ${x.count}`).join(", ")}
              </Tile>
            </dl>
            {h.byType.length > 0 && (
              <Card className="hue-violet mt-4 p-4 sm:p-5">
                <RankBars testId="events-by-type" rows={h.byType.map((t) => ({ key: t.name, label: <span className="font-mono text-[0.8125rem]">{t.name}</span>, value: t.count, text: t.count }))} />
              </Card>
            )}
            {h.truncated && <p className="mt-2 text-xs text-graphite-600">Showing the most frequent event types only.</p>}
            {h.totalInWindow === 0 && <p className="mt-2 text-xs text-graphite-600">No events in this range. The last one arrived earlier.</p>}
          </>
        )}
      </section>
    </>
  );
}

function Tile({ hue, label, children, small, className }: { hue: Hue; label: string; children: React.ReactNode; small?: boolean; className?: string }) {
  return (
    <div className={cx(hueClass[hue], "min-w-0 rounded-[var(--radius-card)] bg-hue-soft p-4 sm:p-5", className)}>
      <dt className="text-[0.8125rem] font-semibold text-hue-ink">{label}</dt>
      <dd className={cx("tabular mt-1 break-words font-bold tracking-[-0.03em] text-navy-900", small ? "text-lg leading-7" : "text-[2.5rem] leading-none")}>{children}</dd>
    </div>
  );
}
