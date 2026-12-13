import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { ButtonLink, Card, EmptyState, Logo, Select, Button } from "@/components/ui";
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
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Link href="/" aria-label="DigiTechzo Commerce home">
          <Logo className="text-navy-900 max-[480px]:[&_span_span]:hidden" />
        </Link>
        <ButtonLink href="/signup">Get started</ButtonLink>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-16 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight text-navy-900">Pricing</h1>
        <p className="mt-2 max-w-2xl text-sm text-graphite-700">
          Prices are shown in your local currency where we have published one. {SOURCE_NOTE[visitor.source]}
        </p>

        <form action={setCurrencyAction} className="mt-5 flex max-w-xs items-end gap-2">
          <div className="flex-1">
            <label htmlFor="currency" className="mb-1 block text-xs font-medium text-graphite-700">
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

        {view.usedFallback ? (
          <p role="status" className="mt-4 max-w-2xl rounded-md border border-graphite-200 bg-graphite-50 px-3 py-2 text-sm text-graphite-700">
            Prices in {view.requestedCurrency} are not published yet, so these are shown in {view.currency}. Nothing is converted for you.
          </p>
        ) : null}

        {!view.usedFallback && view.missingPlans.length > 0 ? (
          <p role="status" className="mt-4 max-w-2xl rounded-md border border-graphite-200 bg-graphite-50 px-3 py-2 text-sm text-graphite-700">
            {view.missingPlans.join(", ")} {view.missingPlans.length === 1 ? "is" : "are"} not priced in {view.currency} yet. Nothing is converted for you.
          </p>
        ) : null}

        <div className="mt-8">
          {view.prices.length === 0 ? (
            <EmptyState
              title="Pricing will be published soon"
              body="Plans and prices are not final yet. Early access is available now; we will publish prices here before anything is charged."
              action={<ButtonLink href="/signup">Start early access</ButtonLink>}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {view.prices.map((p) => (
                <Card key={`${p.planKey}-${p.billingPeriod}`} className="p-5">
                  <h2 className="text-base font-semibold text-navy-900">{p.planName}</h2>
                  <p className="mt-3 text-3xl font-semibold text-navy-900">
                    {p.display}
                    <span className="ml-1 text-sm font-normal text-graphite-500">/ {periodLabel(p.billingPeriod)}</span>
                  </p>
                </Card>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
