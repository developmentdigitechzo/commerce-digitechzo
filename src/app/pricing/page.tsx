import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { ButtonLink, EmptyState, Select, Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Scene } from "@/components/art";
import { MarketingShell } from "@/components/marketing";
import { tileHue } from "@/components/marketing/look";
import { Awning } from "@/components/marketing/stage";
import { CURRENCY_COOKIE, resolveVisitorCurrency, selectableCurrencies } from "@/lib/locale/currency";
import { getDb } from "@/server/db/client";
import { getPricingView } from "@/server/modules/pricing";
import { setCurrencyAction } from "./actions";

export const metadata: Metadata = { title: "Pricing" };
export const dynamic = "force-dynamic";

const SOURCE_NOTE: Record<string, string> = {
  choice: "You chose this currency.",
  country: "Shown in the currency of your country.",
  language: "Shown in the currency suggested by your browser language.",
  fallback: "We could not detect your country, so a default currency is shown.",
};

export default async function PricingPage() {
  const h = await headers();
  const c = await cookies();
  const visitor = resolveVisitorCurrency({ get: (n) => h.get(n), cookie: c.get(CURRENCY_COOKIE)?.value });
  const view = await getPricingView(await getDb(), visitor.currency);
  const periodLabel = (p: string) => (p === "year" ? "year" : "month");

  return (
    <MarketingShell>

        <section className="hue-green relative overflow-hidden bg-hue-soft">
          <Awning />
          <span aria-hidden="true" className="absolute -right-24 top-10 h-[24rem] w-[24rem] rounded-full bg-hue opacity-25 sm:h-[38rem] sm:w-[38rem]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 pb-14 pt-8 sm:pb-20 sm:pt-12 lg:grid-cols-[1.2fr_1fr]">
           <div>
            <p className="text-sm font-bold text-hue-ink">Plans and prices</p>
            <h1 className="mt-2 text-[clamp(3.5rem,1.6rem+7vw,7.5rem)] font-bold leading-[0.9] tracking-[-0.055em] text-navy-900">Pricing</h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-700">
              Prices are shown in your local currency where we have published one. {SOURCE_NOTE[visitor.source]}
            </p>

            <form action={setCurrencyAction} className="mt-8 flex max-w-sm items-end gap-2 rounded-[var(--radius-card)] bg-white p-3 shadow-e2">
              <div className="flex-1">
                <label htmlFor="currency" className="mb-1.5 block text-[0.8125rem] font-medium text-graphite-700">
                  Currency
                </label>
                <Select id="currency" name="currency" defaultValue={view.currency}>
                  {selectableCurrencies.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </Select>
              </div>
              <SubmitButton variant="secondary" pendingLabel="Applying…">
                Apply
              </SubmitButton>
            </form>
           </div>
           <Scene name="money" className="mx-auto h-48 animate-pop sm:h-72 lg:h-[22rem]" />
          </div>
        </section>

        <section className="hue-green mx-auto max-w-6xl px-5 py-12 sm:py-16">
          {view.usedFallback ? (
            <div className="mx-auto mb-6 max-w-2xl">
              <Alert tone="info">
                Prices in {view.requestedCurrency} are not published yet, so these are shown in {view.currency}. Nothing is converted for you.
              </Alert>
            </div>
          ) : null}

          {!view.usedFallback && view.missingPlans.length > 0 ? (
            <div className="mx-auto mb-6 max-w-2xl">
              <Alert tone="info">
                {view.missingPlans.join(", ")} {view.missingPlans.length === 1 ? "is" : "are"} not priced in {view.currency} yet. Nothing is converted for you.
              </Alert>
            </div>
          ) : null}

          {view.prices.length === 0 ? (
            <div className="mx-auto max-w-2xl">
              <EmptyState
                icon="billing"
                title="Pricing will be published soon"
                body="Plans and prices are not final yet. Early access is available now; we will publish prices here before anything is charged."
                action={<ButtonLink href="/signup">Start early access</ButtonLink>}
              />
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {view.prices.map((p, i) => (
                <article key={`${p.planKey}-${p.billingPeriod}`} className={`${tileHue(i)} reveal relative flex flex-col overflow-hidden rounded-[2rem] bg-hue-soft p-7 pt-14`}>
                  {/* price tag hole */}
                  <span aria-hidden="true" className="absolute left-1/2 top-5 h-5 w-5 -translate-x-1/2 rounded-full bg-white shadow-[inset_0_2px_3px_rgb(11_27_51/0.25)]" />
                  <h2 className="text-2xl font-bold tracking-[-0.02em] text-navy-900">{p.planName}</h2>
                  <p className="mt-4 text-[3rem] font-bold leading-none tracking-[-0.045em] text-navy-900 tabular">
                    {p.display}
                    <span className="ml-1.5 text-sm font-normal tracking-normal text-graphite-700">/ {periodLabel(p.billingPeriod)}</span>
                  </p>
                  <ButtonLink href="/signup" variant="secondary" className="mt-8">
                    Get started
                  </ButtonLink>
                </article>
              ))}
            </div>
          )}
        </section>
    </MarketingShell>
  );
}
