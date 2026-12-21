import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { ButtonLink, Card, EmptyState, Select, Button, Alert } from "@/components/ui";
import { MarketingFooter, MarketingHeader } from "@/components/marketing";
import { CURRENCY_COOKIE, resolveVisitorCurrency, selectableCurrencies } from "@/lib/locale/currency";
import { getDb } from "@/server/db/client";
import { getPricingView } from "@/server/modules/pricing";
import { setCurrencyAction } from "./actions";

export const metadata: Metadata = { title: "Pricing · DigiTechzo Commerce" };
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
    <div className="min-h-dvh bg-white">
      <MarketingHeader current="pricing" />

      <main>
        <section className="relative overflow-hidden border-b border-graphite-200 bg-canvas">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(48rem_20rem_at_50%_-6rem,var(--color-accent-50),transparent_70%)]"
          />
          <div className="relative mx-auto max-w-6xl px-5 pb-12 pt-14 text-center sm:px-6 sm:pb-16 sm:pt-20">
            <p className="text-sm font-semibold text-accent-700">Plans and prices</p>
            <h1 className="mx-auto mt-2 max-w-3xl text-headline text-navy-900">Pricing</h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-graphite-600 sm:text-lg">
              Prices are shown in your local currency where we have published one. {SOURCE_NOTE[visitor.source]}
            </p>

            <form action={setCurrencyAction} className="mx-auto mt-8 flex max-w-xs items-end gap-2 text-left">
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
              <Button type="submit" variant="secondary">
                Apply
              </Button>
            </form>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-12 sm:px-6 sm:py-16">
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
              {view.prices.map((p) => (
                <Card key={`${p.planKey}-${p.billingPeriod}`} className="flex flex-col p-7">
                  <h2 className="text-title text-navy-900">{p.planName}</h2>
                  <p className="mt-4 text-[2.5rem] font-semibold leading-none tracking-[-0.03em] text-navy-900 tabular">
                    {p.display}
                    <span className="ml-1.5 text-sm font-normal tracking-normal text-graphite-500">/ {periodLabel(p.billingPeriod)}</span>
                  </p>
                  <ButtonLink href="/signup" variant="secondary" className="mt-8">
                    Get started
                  </ButtonLink>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
