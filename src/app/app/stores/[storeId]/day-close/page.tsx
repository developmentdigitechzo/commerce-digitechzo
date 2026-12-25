import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { ActionForm, AField, ATextarea } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, ButtonLink, Card, PageHeader } from "@/components/ui";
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
  const rows: { label: string; count?: number; value: number; testId?: string }[] = [
    { label: "Counter: cash", count: s.counter.cash.count, value: s.counter.cash.totalMinor, testId: "sum-cash" },
    { label: "Counter: card at counter", count: s.counter.card.count, value: s.counter.card.totalMinor, testId: "sum-card" },
    { label: "Counter: UPI at counter", count: s.counter.upi.count, value: s.counter.upi.totalMinor, testId: "sum-upi" },
    { label: "Online: paid", count: s.online.paid.count, value: s.online.paid.totalMinor, testId: "sum-online" },
    { label: "Online: pay on delivery, not yet collected", count: s.online.payOnDelivery.count, value: s.online.payOnDelivery.totalMinor },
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
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3" aria-label="Choose a day">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="date" className="text-sm font-medium text-graphite-900">Day</label>
          <input id="date" name="date" type="date" defaultValue={status.date} max={status.today} className="min-h-11 rounded-[var(--radius-control)] border border-graphite-400 bg-white px-3 text-base md:min-h-10 md:text-sm" data-testid="day-picker" />
        </div>
        <button type="submit" className="min-h-11 rounded-[var(--radius-control)] border border-graphite-300 bg-white px-4 text-sm font-medium md:min-h-10">Show day</button>
      </form>

      <Card className="mb-6">
        <div className="flex items-center justify-between border-b border-graphite-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-navy-900">{status.date}{status.date === status.today ? " (today)" : ""}</h2>
          <span className="text-xs font-medium text-graphite-700" data-testid="day-state">{closed ? `Closed${status.closing!.revision > 1 ? ` (revision ${status.closing!.revision})` : ""}` : status.closing ? "Reopened" : "Open: totals can still change"}</span>
        </div>
        <dl className="divide-y divide-graphite-100 text-sm" data-testid="day-summary">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3 px-4 py-2.5" data-testid={r.testId}>
              <dt className="text-graphite-700">{r.label}{r.count !== undefined && <span className="ml-2 text-xs text-graphite-500">{r.count} sale{r.count === 1 ? "" : "s"}</span>}</dt>
              <dd className="font-medium tabular-nums">{m(r.value)}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 bg-graphite-50 px-4 py-2.5 font-semibold" data-testid="sum-total"><dt>Total sales</dt><dd className="tabular-nums">{m(s.salesMinor)}</dd></div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5"><dt className="text-graphite-700">Discounts given</dt><dd className="tabular-nums">{m(s.discountMinor)}</dd></div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5"><dt className="text-graphite-700">Tax in these sales</dt><dd className="tabular-nums">{m(s.taxMinor)}</dd></div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5" data-testid="sum-refunds"><dt className="text-graphite-700">Refunds recorded<span className="ml-2 text-xs text-graphite-500">{s.refundCount} refund{s.refundCount === 1 ? "" : "s"}, {s.voidedCounterBills} voided bill{s.voidedCounterBills === 1 ? "" : "s"}</span></dt><dd className="tabular-nums">{m(s.refundsMinor)}</dd></div>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 font-semibold" data-testid="sum-expected"><dt>Cash expected in the till</dt><dd className="tabular-nums">{m(status.expectedCashMinor)}</dd></div>
        </dl>
        <p className="border-t border-graphite-200 px-4 py-3 text-xs text-graphite-600">Expected cash = counter cash sales minus cash refunds recorded that day. Opening float is not included.</p>
      </Card>

      {closed ? (
        <Card className="mb-6 p-4" >
          <h2 className="mb-2 text-sm font-semibold text-navy-900">Closed count</h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-3" data-testid="closed-details">
            <div><dt className="text-graphite-600">Counted cash</dt><dd className="font-semibold tabular-nums">{m(status.closing!.countedCashMinor)}</dd></div>
            <div><dt className="text-graphite-600">Difference</dt><dd className={`font-semibold tabular-nums ${status.closing!.varianceMinor < 0 ? "text-danger-700" : ""}`} data-testid="closed-variance">{status.closing!.varianceMinor > 0 ? "+" : ""}{m(status.closing!.varianceMinor)}</dd></div>
            <div><dt className="text-graphite-600">Closed</dt><dd>{formatDateTime(status.closing!.closedAt, timezone)}</dd></div>
          </dl>
          {status.closing!.note && <p className="mt-2 text-sm text-graphite-700">Note: {status.closing!.note}</p>}
          <p className="mt-3 text-sm text-graphite-700">A closed day cannot be edited, and no new bill or void is accepted for it.</p>
          {ctx.role === "owner" && (
            <ActionForm action={reopenDayAction} testId="reopen-form" className="mt-4 flex flex-col gap-3 sm:max-w-md">
              <input type="hidden" name="storeId" value={store.id} />
              <input type="hidden" name="date" value={status.date} />
              <AField label="Reason for reopening" name="reason" maxLength={300} />
              <div><SubmitButton variant="secondary" pendingLabel="Reopening…">Reopen this day (owner)</SubmitButton></div>
            </ActionForm>
          )}
        </Card>
      ) : canClose ? (
        <Card className="mb-6 p-4">
          <h2 className="mb-1 text-sm font-semibold text-navy-900">Close {status.date}</h2>
          <p className="mb-3 text-sm text-graphite-600">Count the cash in the till and enter it. The difference is saved with the day. After closing, the day cannot be edited.</p>
          <ActionForm action={closeDayAction} testId="close-day-form" className="flex flex-col gap-3 sm:max-w-md">
            <input type="hidden" name="storeId" value={store.id} />
            <input type="hidden" name="date" value={status.date} />
            <AField label={`Cash counted (${currency})`} name="countedCash" inputMode="decimal" hint={`Expected ${minorToMajorString(status.expectedCashMinor, currency)}.`} errorKey="countedCash" />
            <ATextarea label="Note (optional)" name="note" rows={2} maxLength={300} />
            <div><SubmitButton pendingLabel="Closing…">Close the day</SubmitButton></div>
          </ActionForm>
        </Card>
      ) : (
        <p className="mb-6 text-sm text-graphite-700">Only an owner, admin or manager can close the day.</p>
      )}

      <Card>
        <div className="border-b border-graphite-200 px-4 py-3 text-sm font-semibold text-navy-900">Closed days</div>
        {history.length === 0 ? (
          <p className="px-4 py-4 text-sm text-graphite-600">No days closed yet.</p>
        ) : (
          <ul className="divide-y divide-graphite-200" data-testid="closing-history">
            {history.map((h) => (
              <li key={h.id}>
                <a href={`?date=${h.businessDate}`} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 hover:bg-graphite-50">
                  <span className="text-sm font-medium text-graphite-900">{h.businessDate}</span>
                  <span className="text-xs text-graphite-600">{h.status === "closed" ? `${m(h.summary.salesMinor)} sales · difference ${m(h.varianceMinor)}` : "Reopened"}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
