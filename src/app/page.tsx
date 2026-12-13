import Link from "next/link";
import { ButtonLink, Logo } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

const pillars: { title: string; body: string; icon: IconName }[] = [
  {
    title: "Commerce Infrastructure",
    body: "Run a new store: catalogue, cart, checkout, orders and inventory.",
    icon: "products",
  },
  {
    title: "Unified Integrations",
    body: "Connect an existing store without migrating it.",
    icon: "integrations",
  },
  {
    title: "Intelligent Automation",
    body: "Trigger, condition, delay and action rules that are consent-aware and traceable. Early version: it runs with a test outbox only; live messaging is not connected yet.",
    icon: "automations",
  },
  {
    title: "Commerce Intelligence",
    body: "Store activity and workflow outcomes with clear definitions. Planned: dashboards are not available yet.",
    icon: "analytics",
  },
];

const paths: { href: string; title: string; body: string; cta: string; icon: IconName }[] = [
  {
    href: "/signup?path=create",
    title: "Create a New Store",
    body: "Launch and manage a store on DigiTechzo Commerce.",
    cta: "Create store",
    icon: "stores",
  },
  {
    href: "/signup?path=connect",
    title: "Connect Existing Store",
    body: "Keep your current website. No migration.",
    cta: "Connect store",
    icon: "integrations",
  },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Logo className="text-navy-900 max-[480px]:[&_span_span]:hidden" />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/pricing" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-graphite-700 hover:bg-graphite-100 md:min-h-10">
            Pricing
          </Link>
          <Link href="/login" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-graphite-700 hover:bg-graphite-100 md:min-h-10">
            Sign in
          </Link>
          <ButtonLink href="/signup">Get started</ButtonLink>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-12 pt-10 sm:pt-16">
          <p className="text-sm font-medium text-accent-700">The intelligent operating platform for modern commerce</p>
          <h1 className="mt-2 max-w-3xl text-4xl font-semibold tracking-tight text-navy-900 sm:text-5xl">Commerce, Connected.</h1>
          <p className="mt-4 max-w-2xl text-base text-graphite-700 sm:text-lg">
            Build your store. Connect your ecosystem. Automate your operations. Understand your growth.
          </p>

          <div className="mt-8 grid max-w-3xl gap-4 sm:grid-cols-2">
            {paths.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="group flex items-start gap-4 rounded-[var(--radius-card)] border border-graphite-200 p-5 transition-colors hover:border-navy-900"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-navy-900 text-white">
                  <Icon name={p.icon} size="lg" />
                </span>
                <span className="flex flex-col">
                  <span className="text-base font-semibold text-navy-900">{p.title}</span>
                  <span className="mt-1 text-sm text-graphite-700">{p.body}</span>
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-700 group-hover:underline">
                    {p.cta} <Icon name="next" size="sm" />
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="border-t border-graphite-200 bg-graphite-50">
          <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 sm:grid-cols-2 lg:grid-cols-4">
            {pillars.map((p) => (
              <div key={p.title} className="flex items-start gap-3">
                <Icon name={p.icon} className="mt-0.5 text-accent-700" />
                <div>
                  <h2 className="text-sm font-semibold text-navy-900">{p.title}</h2>
                  <p className="mt-1 text-sm text-graphite-700">{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-5 py-6 text-xs text-graphite-500">
        Early access. Capabilities are listed only when implemented and tested.
      </footer>
    </div>
  );
}
