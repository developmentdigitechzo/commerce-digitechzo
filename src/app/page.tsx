import Link from "next/link";
import { Badge, ButtonLink, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { MarketingFooter, MarketingHeader } from "@/components/marketing";

type Availability = "available" | "early" | "planned";

const availability: Record<Availability, { label: string; tone: "success" | "info" | "neutral" }> = {
  available: { label: "Available", tone: "success" },
  early: { label: "Early version", tone: "info" },
  planned: { label: "Planned", tone: "neutral" },
};

/** Only what is implemented and tested is "Available" (docs/STATUS.md). Everything else says so. */
const capabilities: { title: string; body: string; icon: IconName; state: Availability; note?: string }[] = [
  {
    title: "Store and catalogue",
    body: "Products, variants, stock levels, categories and an industry template for your storefront.",
    icon: "products",
    state: "available",
  },
  {
    title: "Cart, checkout and orders",
    body: "Checkout with cash on delivery, an orders list and clear order and payment status.",
    icon: "orders",
    state: "available",
    note: "Online payment providers are planned.",
  },
  {
    title: "Connect an existing website",
    body: "Keep your custom website. Send events with a key that is shown once; the store shows Connected only after a real event arrives.",
    icon: "integrations",
    state: "available",
    note: "WooCommerce and Shopify connectors are planned.",
  },
  {
    title: "Domains and search settings",
    body: "Add your own domain with DNS checks, set page titles and descriptions, and publish a sitemap.",
    icon: "globe",
    state: "available",
  },
  {
    title: "Intelligent automation",
    body: "Trigger, condition, delay and action rules that are consent-aware and traceable.",
    icon: "automations",
    state: "early",
    note: "Runs with a test outbox only; live messaging is not connected yet.",
  },
  {
    title: "Commerce intelligence",
    body: "Store activity and workflow outcomes with clear definitions.",
    icon: "analytics",
    state: "planned",
    note: "Dashboards are not available yet.",
  },
];

const paths: { href: string; title: string; body: string; cta: string; icon: IconName; points: string[] }[] = [
  {
    href: "/signup?path=create",
    title: "Create a New Store",
    body: "Launch and manage a store on DigiTechzo Commerce.",
    cta: "Create store",
    icon: "stores",
    points: ["Catalogue, stock and storefront", "Checkout with cash on delivery", "Your own domain"],
  },
  {
    href: "/signup?path=connect",
    title: "Connect Existing Store",
    body: "Keep your current website. No migration.",
    cta: "Connect store",
    icon: "integrations",
    points: ["Works with a custom website today", "One key, shown once", "Live connection status"],
  },
];

const steps: { title: string; items: string[] }[] = [
  { title: "Create a New Store", items: ["Create a draft store with country, currency and time zone", "Add products and set checkout, shipping and tax", "Publish when every required step is complete"] },
  { title: "Connect Existing Store", items: ["Add your website address and receive a key", "Send your first event from your website", "See the connection turn Connected after a real event"] },
];

const principles: { title: string; body: string; icon: IconName }[] = [
  { title: "Status you can trust", body: "Work that is only queued is never shown as done. Every status comes from saved data.", icon: "success" },
  { title: "Each workspace kept separate", body: "Stores, keys and events belong to one workspace and are checked on the server for every request.", icon: "lock" },
  { title: "Built for growth in stages", body: "Unbuilt capabilities are labelled Planned. You see what works today, not a promise.", icon: "layers" },
];

/** Schematic of the shared foundation (no numbers, no invented data). */
function FoundationDiagram() {
  const node = (icon: IconName, title: string, sub: string, state: Availability) => (
    <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur-sm sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-accent-500">
          <Icon name={icon} />
        </span>
        <span
          className={cx(
            "rounded-full px-2 py-0.5 text-[0.6875rem] font-medium",
            state === "available" ? "bg-accent-500/15 text-accent-100" : state === "early" ? "bg-white/10 text-graphite-200" : "bg-white/5 text-graphite-300",
          )}
        >
          {availability[state].label}
        </span>
      </div>
      <div>
        <div className="text-sm font-semibold text-white">{title}</div>
        <div className="mt-0.5 text-[0.8125rem] leading-5 text-graphite-300">{sub}</div>
      </div>
    </div>
  );
  const arrow = (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center text-graphite-400 md:-mx-1">
      <Icon name="next" size="sm" className="rotate-90 md:rotate-0" />
    </span>
  );
  return (
    <figure className="relative overflow-hidden rounded-[var(--radius-panel)] bg-navy-950 p-5 shadow-e4 sm:p-8">
      <div aria-hidden="true" className="pointer-events-none absolute -top-32 left-1/2 h-64 w-[36rem] -translate-x-1/2 rounded-full bg-accent-500/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 right-0 h-72 w-72 rounded-full bg-navy-700/60 blur-3xl" />
      <figcaption className="relative mb-5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-white">One foundation for both paths</span>
        <span className="text-xs text-graphite-300">Workspace · Events · Automation · Intelligence</span>
      </figcaption>
      <div className="relative flex flex-col gap-2 md:flex-row md:items-stretch">
        {node("stores", "Your store", "New store on DigiTechzo, or your existing website", "available")}
        {arrow}
        {node("webhook", "Event intake", "One event model; duplicates ignored, bad requests refused", "available")}
        {arrow}
        {node("automations", "Automation", "Consent-aware rules; test outbox only today", "early")}
        {arrow}
        {node("analytics", "Intelligence", "Clear definitions; dashboards not built yet", "planned")}
      </div>
    </figure>
  );
}

export default function Home() {
  return (
    <div className="min-h-dvh bg-white">
      <MarketingHeader current="home" />

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[36rem] bg-[radial-gradient(60rem_28rem_at_50%_-8rem,var(--color-accent-50),transparent_70%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[linear-gradient(to_right,rgb(11_27_51/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(11_27_51/0.04)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]"
          />
          <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-14 text-center sm:px-6 sm:pb-20 sm:pt-24">
            <Badge tone="outline" className="max-w-full whitespace-normal bg-white/80 py-1 pl-2 pr-3 shadow-e1">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-600" />
              Early access<span className="hidden sm:inline"> · The intelligent operating platform for modern commerce</span>
            </Badge>
            <h1 className="mx-auto mt-6 max-w-4xl font-[family-name:var(--font-display)] text-display text-navy-900">Commerce, Connected.</h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-graphite-600 sm:text-xl">
              Build your store. Connect your ecosystem. Automate your operations. Understand your growth.
            </p>

            <div className="mx-auto mt-10 grid max-w-4xl gap-4 text-left sm:grid-cols-2">
              {paths.map((p) => (
                <Link
                  key={p.href}
                  href={p.href}
                  className="group relative flex flex-col rounded-[var(--radius-panel)] border border-graphite-200 bg-white p-6 shadow-e2 transition-[box-shadow,border-color,transform] duration-200 ease-standard hover:-translate-y-0.5 hover:border-graphite-300 hover:shadow-e3 sm:p-7"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-white shadow-e2">
                    <Icon name={p.icon} size="lg" />
                  </span>
                  <span className="mt-5 text-xl font-semibold tracking-[-0.015em] text-navy-900">{p.title}</span>
                  <span className="mt-1.5 text-[0.9375rem] leading-6 text-graphite-600">{p.body}</span>
                  <ul className="mt-4 space-y-1.5 text-sm text-graphite-700">
                    {p.points.map((pt) => (
                      <li key={pt} className="flex items-center gap-2">
                        <Icon name="check" size="sm" className="text-accent-700" />
                        {pt}
                      </li>
                    ))}
                  </ul>
                  <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-700">
                    {p.cta}
                    <Icon name="next" size="sm" className="transition-transform duration-200 group-hover:translate-x-0.5" />
                  </span>
                </Link>
              ))}
            </div>
            <p className="mt-6 text-sm text-graphite-500">Both paths share one workspace, one event model and one automation layer.</p>
          </div>
        </section>

        {/* Foundation */}
        <section aria-label="Platform foundation" className="mx-auto max-w-6xl px-5 pb-20 sm:px-6 sm:pb-28">
          <FoundationDiagram />
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="scroll-mt-20 border-t border-graphite-200 bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-28">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-accent-700">Platform</p>
              <h2 className="mt-2 text-headline text-navy-900">What works today, clearly labelled.</h2>
              <p className="mt-4 text-lg leading-8 text-graphite-600">
                Every capability shows its real state. Planned work is marked as planned, never as finished.
              </p>
            </div>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {capabilities.map((c) => (
                <li key={c.title} className="flex flex-col rounded-[var(--radius-card)] border border-graphite-200 bg-white p-6 shadow-e1">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-50 text-accent-700">
                      <Icon name={c.icon} />
                    </span>
                    <Badge tone={availability[c.state].tone}>{availability[c.state].label}</Badge>
                  </div>
                  <h3 className="mt-5 text-title text-navy-900">{c.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-graphite-600">{c.body}</p>
                  {c.note && <p className="mt-auto pt-4 text-[0.8125rem] leading-5 text-graphite-500">{c.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-20 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-28">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-accent-700">How it works</p>
              <h2 className="mt-2 text-headline text-navy-900">Two ways to start. Three steps each.</h2>
            </div>
            <div className="mt-12 grid gap-6 lg:grid-cols-2">
              {steps.map((s) => (
                <div key={s.title} className="rounded-[var(--radius-panel)] border border-graphite-200 bg-gradient-to-b from-white to-graphite-50 p-6 sm:p-8">
                  <h3 className="text-title text-navy-900">{s.title}</h3>
                  <ol className="mt-6 space-y-5">
                    {s.items.map((it, i) => (
                      <li key={it} className="flex gap-4">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white tabular">{i + 1}</span>
                        <span className="pt-1 text-[0.9375rem] leading-6 text-graphite-700">{it}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>

            <ul className="mt-16 grid gap-8 border-t border-graphite-200 pt-12 md:grid-cols-3">
              {principles.map((p) => (
                <li key={p.title}>
                  <Icon name={p.icon} size="lg" className="text-navy-900" />
                  <h3 className="mt-4 text-[0.9375rem] font-semibold text-navy-900">{p.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-graphite-600">{p.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Closing call to action */}
        <section className="px-5 pb-20 sm:px-6 sm:pb-28">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[var(--radius-panel)] bg-navy-900 px-6 py-14 text-center shadow-e4 sm:px-12 sm:py-20">
            <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[40rem] -translate-x-1/2 rounded-full bg-accent-500/25 blur-3xl" />
            <h2 className="relative text-headline text-white">Start with the path that fits your business.</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-lg leading-8 text-graphite-300">Create an account in minutes. Early access is open now.</p>
            <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <ButtonLink href="/signup" size="lg" variant="secondary" className="border-transparent">
                Create account
              </ButtonLink>
              <ButtonLink href="/pricing" size="lg" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">
                See pricing
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
