import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { ActionForm, AField, ATextarea } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, ButtonLink, Card, PageHeader, buttonClass } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { BlockTitle, HuePanel } from "@/components/living/pieces";
import life from "@/components/living/living.module.css";
import { hueClass, type Hue } from "@/lib/page-look";
import { closeDayAction, reopenDayAction } from "@/server/actions/ops";
import { getDayStatus, listDayClosings } from "@/server/modules/day-close";
import { isDomainError } from "@/server/modules/errors";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../commerce-shared";

export const metadata = { title: "Day close" };
export const dynamic = "force-dynamic";

export default async function DayClosePage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ date?: string }> }) {
  const { storeId } = await params;
  const { date: dateParam } = await searchParams;
  const page = await loadCommercePage(storeId, "Day close", "orders.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, currency, timezone } = page;
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Day close" }];
  let status;
  let badDate = false;
  try {
    status = await getDayStatus(db, ctx, store.id, dateParam);
  } catch (e) {
    if (!isDomainError(e) || e.code !== "validation") throw e;
    badDate = true;
    status = await getDayStatus(db, ctx, store.id);
  }
  const history = await listDayClosings(db, ctx, store.id);
  const s = status.summary;
  const closed = status.closing?.status === "closed";
  const canClose = can(ctx.role, "day.close");
  const m = (n: number) => formatMinor(n, currency);
  const rows: { label: string; count?: number; value: number; testId?: string; hue: Hue; icon: IconName }[] = [
    { label: "Counter: cash", count: s.counter.cash.count, value: s.counter.cash.totalMinor, testId: "sum-cash", hue: "green", icon: "billing" },
    { label: "Counter: card at counter", count: s.counter.card.count, value: s.counter.card.totalMinor, testId: "sum-card", hue: "violet", icon: "billing" },
    { label: "Counter: UPI at counter", count: s.counter.upi.count, value: s.counter.upi.totalMinor, testId: "sum-upi", hue: "sky", icon: "bolt" },
    { label: "Online: paid", count: s.online.paid.count, value: s.online.paid.totalMinor, testId: "sum-online", hue: "teal", icon: "globe" },
    { label: "Online: pay on delivery, not yet collected", count: s.online.payOnDelivery.count, value: s.online.payOnDelivery.totalMinor, hue: "marigold", icon: "shipping" },
  ];
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Day close"
        description={`Totals for one day in the store's time zone (${status.timeZone}). Counter payments are what your staff recorded as received.`}
        actions={can(ctx.role, "counter.bill") && <ButtonLink href={`/app/stores/${store.id}/counter`} variant="secondary">Counter billing</ButtonLink>}
      />
      {badDate && <Alert tone="warning">That date is not valid, so today is shown.</Alert>}
      <form method="get" className="mb-5 flex items-end gap-2" aria-label="Choose a day">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-none">
          <label htmlFor="date" className="text-sm font-semibold text-navy-900">Day</label>
          <input id="date" name="date" type="date" defaultValue={status.date} max={status.today} className="min-h-11 w-full min-w-0 rounded-[var(--radius-control)] border border-graphite-400 bg-white px-3 text-base md:min-h-10 md:text-sm" data-testid="day-picker" />
        </div>
        <button type="submit" className={buttonClass("secondary")}>Show day</button>
      </form>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      {/* The day as a till receipt. */}
      <section aria-label={`Totals for ${status.date}`} className="drop-shadow-[0_6px_14px_rgb(11_27_51/0.12)]">
        <div className={`${life.receipt} relative overflow-clip rounded-t-[var(--radius-card)] bg-white`}>
          <div className="flex items-start justify-between gap-3 px-5 pt-5">
            <div>
              <h2 className="text-xl font-bold tracking-[-0.025em] text-navy-900"><span className="whitespace-nowrap">{status.date}</span>{status.date === status.today ? " (today)" : ""}</h2>
              <p className="text-sm text-graphite-600">{store.name}</p>
            </div>
            {closed ? (
              <span className={`${life.stamp} -rotate-6 rounded-lg border-[3px] border-success-700 px-2.5 py-1 text-sm font-bold text-success-700`} data-testid="day-state">
                Closed{status.closing!.revision > 1 ? ` (revision ${status.closing!.revision})` : ""}
              </span>
            ) : (
              <span className="max-w-[9.5rem] rounded-2xl bg-warning-50 px-3 py-1.5 text-right text-xs font-semibold leading-4 text-warning-700" data-testid="day-state">
                {status.closing ? "Reopened" : "Open: totals can still change"}
              </span>
            )}
          </div>
          <dl className={`${life.print} px-5 pb-1 pt-4 text-sm`} data-testid="day-summary">
            {rows.map((r) => (
              <div key={r.label} className="flex min-h-11 items-center gap-3 py-1.5" data-testid={r.testId}>
                <dt className="flex min-w-0 items-center gap-2.5 text-graphite-900">
                  <span aria-hidden="true" className={`${hueClass[r.hue]} flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-hue-soft text-hue-ink`}>
                    <Icon name={r.icon} size="sm" />
                  </span>
                  <span>
                    {r.label}
                    {r.count !== undefined && <span className="block text-xs text-graphite-600">{r.count} sale{r.count === 1 ? "" : "s"}</span>}
                  </span>
                </dt>
                <dd className="tabular ml-auto shrink-0 font-semibold text-navy-900">{m(r.value)}</dd>
              </div>
            ))}
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t-2 border-dashed border-graphite-300 pb-2 pt-3" data-testid="sum-total">
              <dt className="text-base font-bold text-navy-900">Total sales</dt>
              <dd className="tabular text-[1.75rem] font-bold leading-9 tracking-[-0.04em] text-navy-900">{m(s.salesMinor)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1.5"><dt className="text-graphite-700">Discounts given</dt><dd className="tabular-nums">{m(s.discountMinor)}</dd></div>
            <div className="flex items-center justify-between gap-3 py-1.5"><dt className="text-graphite-700">Tax in these sales</dt><dd className="tabular-nums">{m(s.taxMinor)}</dd></div>
            <div className="flex items-center justify-between gap-3 py-1.5" data-testid="sum-refunds"><dt className="text-graphite-700">Refunds recorded<span className="block text-xs text-graphite-600">{s.refundCount} refund{s.refundCount === 1 ? "" : "s"}, {s.voidedCounterBills} voided bill{s.voidedCounterBills === 1 ? "" : "s"}</span></dt><dd className="tabular-nums">{m(s.refundsMinor)}</dd></div>
          </dl>
        </div>
      </section>

      <div className="flex flex-col gap-5">
      {/* The till: what should be in it, then the count. */}
      <HuePanel hue="green" className="sm:p-6">
        <dl data-testid="sum-expected">
          <dt className="text-sm font-semibold text-hue-ink">Cash expected in the till</dt>
          <dd className="tabular mt-0.5 break-words text-[2.25rem] font-bold leading-[2.75rem] tracking-[-0.045em] text-navy-900">{m(status.expectedCashMinor)}</dd>
        </dl>
        <p className="mt-1 text-xs leading-5 text-graphite-700">Expected cash = counter cash sales minus cash refunds recorded that day. Opening float is not included.</p>
      </HuePanel>

      {closed ? (
        <Card className="p-5">
          <h2 className="mb-3 text-lg font-bold tracking-[-0.02em] text-navy-900">Closed count</h2>
          <dl className="grid grid-cols-2 gap-2 text-sm [&>div]:min-w-0 [&>div]:rounded-2xl [&>div]:bg-graphite-50 [&>div]:px-3.5 [&>div]:py-2.5" data-testid="closed-details">
            <div><dt className="text-graphite-600">Counted cash</dt><dd className="break-words text-lg font-bold tabular-nums text-navy-900">{m(status.closing!.countedCashMinor)}</dd></div>
            <div><dt className="text-graphite-600">Difference</dt><dd className={`break-words text-lg font-bold tabular-nums ${status.closing!.varianceMinor < 0 ? "text-danger-700" : "text-navy-900"}`} data-testid="closed-variance">{status.closing!.varianceMinor > 0 ? "+" : ""}{m(status.closing!.varianceMinor)}</dd></div>
            <div className="col-span-2"><dt className="text-graphite-600">Closed</dt><dd>{formatDateTime(status.closing!.closedAt, timezone)}</dd></div>
          </dl>
          {status.closing!.note && <p className="mt-2 text-sm text-graphite-700">Note: {status.closing!.note}</p>}
          <p className="mt-3 text-sm text-graphite-700">A closed day cannot be edited, and no new bill or void is accepted for it.</p>
          {ctx.role === "owner" && (
            <ActionForm action={reopenDayAction} testId="reopen-form" className="mt-4 flex flex-col gap-3 ">
              <input type="hidden" name="storeId" value={store.id} />
              <input type="hidden" name="date" value={status.date} />
              <AField label="Reason for reopening" name="reason" maxLength={300} />
              <div><SubmitButton variant="secondary" pendingLabel="Reopening…">Reopen this day (owner)</SubmitButton></div>
            </ActionForm>
          )}
        </Card>
      ) : canClose ? (
        <Card className="p-5">
          <h2 className="mb-1 text-lg font-bold tracking-[-0.02em] text-navy-900">Close {status.date}</h2>
          <p className="mb-3 text-sm text-graphite-600">Count the cash in the till and enter it. The difference is saved with the day. After closing, the day cannot be edited.</p>
          <ActionForm action={closeDayAction} testId="close-day-form" className="flex flex-col gap-3 ">
            <input type="hidden" name="storeId" value={store.id} />
            <input type="hidden" name="date" value={status.date} />
            <AField label={`Cash counted (${currency})`} name="countedCash" inputMode="decimal" hint={`Expected ${minorToMajorString(status.expectedCashMinor, currency)}.`} errorKey="countedCash" />
            <ATextarea label="Note (optional)" name="note" rows={2} maxLength={300} />
            <div><SubmitButton pendingLabel="Closing…" className="w-full">Close the day</SubmitButton></div>
          </ActionForm>
        </Card>
      ) : (
        <p className="text-sm text-graphite-700">Only an owner, admin or manager can close the day.</p>
      )}

      </div>
      </div>

      <section className="mt-8">
        <BlockTitle title="Closed days" />
        {history.length === 0 ? (
          <div className="hue-green flex items-center gap-4 rounded-[var(--radius-card)] bg-hue-soft px-5 py-3">
            <Scene name="count" className="w-24 shrink-0" />
            <p className="text-sm font-medium text-graphite-700">No days closed yet.</p>
          </div>
        ) : (
          <ul className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="closing-history">
            {history.map((h) => (
              <li key={h.id}>
                <a href={`?date=${h.businessDate}`} className="flex min-h-16 items-center gap-3 rounded-2xl border border-graphite-200 bg-white px-4 py-3 shadow-e1 transition-transform duration-300 ease-spring hover:-translate-y-1 active:scale-[0.97]">
                  <span aria-hidden="true" className={`${h.status === "closed" ? "hue-green" : "hue-marigold"} flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-hue-soft text-hue-ink`}>
                    <Icon name={h.status === "closed" ? "lock" : "retry"} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-navy-900">{h.businessDate}</span>
                    <span className="block text-xs leading-5 text-graphite-600">{h.status === "closed" ? `${m(h.summary.salesMinor)} sales · difference ${m(h.varianceMinor)}` : "Reopened"}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
