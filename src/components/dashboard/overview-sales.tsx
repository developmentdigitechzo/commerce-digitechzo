import Link from "@/components/link";
import type { TenantOverview } from "@/server/modules/dashboard";
import { Icon } from "@/components/icons";
import { StreetShop, Street, streetHue } from "@/components/living/shop";
import { formatMinor } from "@/lib/money";
import { formatRelative } from "@/lib/format";
import { T } from "@/lib/dashboard-copy";

/** The scoreboard: cross-store orders and order value for the chosen range. Real totals or an honest empty line. */
export function OverviewScoreboard({ o }: { o: TenantOverview }) {
  const native = o.stores.filter((s) => s.ordersAvailable);
  const today = native.reduce((n, s) => n + (s.today?.orders ?? 0), 0);
  return (
    <section aria-label={`Sales, ${T.rangeLabel(o.range).toLowerCase()}`} className="on-dark relative mb-7 overflow-hidden rounded-[var(--radius-card)] bg-navy-900 px-5 py-5 text-white sm:px-7 sm:py-6">
      <span aria-hidden="true" className="absolute -bottom-24 -right-10 h-64 w-64 rounded-full bg-accent-700/60" />
      <span aria-hidden="true" className="absolute -right-20 -top-24 h-52 w-52 rounded-full bg-navy-700" />
      <Coins />
      <div className="relative sm:max-w-[72%]">
        <h2 className="text-sm font-semibold text-accent-100">Sales, {T.rangeLabel(o.range).toLowerCase()}</h2>
        {native.length === 0 ? (
          <p className="mt-2 max-w-md text-[0.9375rem] leading-6 text-white/85" data-testid="overview-no-native">
            Sales appear here once you have a DigiTechzo store. Connected websites show their event activity on their own dashboard.
          </p>
        ) : o.rangeOrders === 0 ? (
          <p className="mt-2 max-w-md text-lg font-semibold leading-7" data-testid="overview-no-orders">
            {T.noDataYet}. <span className="block text-[0.9375rem] font-normal leading-6 text-white/80">No orders in this range yet. Numbers come only from saved orders.</span>
          </p>
        ) : (
          <div data-testid="overview-totals">
            {o.rangeByCurrency && (
              <ul className="mt-1 flex flex-col gap-2">
                {o.rangeByCurrency.map((c) => (
                  <li key={c.currency} data-testid={`overview-${c.currency}`}>
                    <span className="tabular block break-words text-[2rem] font-bold leading-10 tracking-[-0.04em] sm:text-[2.75rem] sm:leading-[3.25rem]">{formatMinor(c.valueMinor, c.currency)}</span>
                    <span className="text-[0.8125rem] text-white/80">
                      order value · {T.paid.toLowerCase()} {formatMinor(c.paidMinor, c.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
              <span className="tabular rounded-full bg-white px-3.5 py-1.5 text-navy-900" data-testid="overview-orders">
                {o.rangeOrders} {o.rangeOrders === 1 ? "order" : "orders"}
              </span>
              <span className="tabular rounded-full bg-white/15 px-3.5 py-1.5">{today} today</span>
            </div>
          </div>
        )}
        {native.length > 1 && <p className="mt-3 text-xs text-white/75">Each store counts days in its own time zone</p>}
      </div>
    </section>
  );
}

function Coins() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 140 120" className="art pointer-events-none absolute -bottom-1 right-1 w-28 opacity-90 max-sm:top-2 max-sm:w-20 sm:right-6 sm:w-48">
      <g className="animate-bob">
        <path d="M34 50h72l7 62a6 6 0 0 1-6 7H33a6 6 0 0 1-6-7z" fill="#ff6a4d" />
        <path d="M50 58V42a20 20 0 0 1 40 0v16" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <circle cx="58" cy="80" r="4" fill="#0b1b33" className="animate-blink" />
        <circle cx="82" cy="80" r="4" fill="#0b1b33" className="animate-blink" />
        <path d="M61 93q9 8 18 0" fill="none" stroke="#0b1b33" strokeWidth="4" strokeLinecap="round" />
      </g>
      <g className="animate-float">
        <circle cx="118" cy="30" r="13" fill="#ffb52e" />
        <circle cx="118" cy="30" r="7.5" fill="none" stroke="#7d4e00" strokeWidth="2.5" />
      </g>
      <g className="animate-float [animation-delay:1.4s]">
        <circle cx="22" cy="34" r="9" fill="#ffb52e" />
        <circle cx="22" cy="34" r="5" fill="none" stroke="#7d4e00" strokeWidth="2" />
      </g>
    </svg>
  );
}

/** Every store as a shop on one street, with its own real counts and a door to its dashboard. */
export function OverviewStreet({ o }: { o: TenantOverview }) {
  return (
    <>
      <Street testId="overview-stores">
        {o.stores.map((s, i) => (
          <StreetShop
            key={s.store.id}
            store={s.store}
            hue={streetHue(i)}
            action={
              <Link
                href={`/app/stores/${s.store.id}/dashboard?range=${o.range}`}
                className="relative z-10 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-white px-3.5 text-sm font-semibold text-hue-ink transition-transform duration-200 ease-spring hover:scale-105 active:scale-95 md:min-h-9"
              >
                Dashboard<span className="sr-only"> of {s.store.name}</span> <Icon name="separator" size="sm" />
              </Link>
            }
          >
            {s.ordersAvailable ? (
              <>
                <span className="tabular text-base font-bold text-navy-900">{s.today?.orders ?? 0}</span> today · <span className="tabular font-semibold text-navy-900">{s.range?.orders ?? 0}</span> in range
              </>
            ) : s.lastEventAt ? (
              `Last event ${formatRelative(s.lastEventAt, o.now)}`
            ) : (
              "No events yet"
            )}
          </StreetShop>
        ))}
      </Street>
      {o.truncated && <p className="mt-3 text-xs text-graphite-600">Showing the first {o.stores.length} of {o.totalStores} stores.</p>}
    </>
  );
}
