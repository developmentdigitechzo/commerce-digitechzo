import Link from "next/link";
import { ButtonLink, Logo } from "@/components/ui";

const pillars = [
  {
    title: "Commerce Infrastructure",
    body: "Create and operate a new online store — catalogue, variants, cart, checkout, orders and inventory.",
  },
  {
    title: "Unified Integrations",
    body: "Connect an existing store without migrating it. Your platform stays the source of truth for checkout and orders.",
  },
  {
    title: "Intelligent Automation",
    body: "Trigger, condition, delay, action and stop rules — consent-aware, idempotent and fully traceable.",
  },
  {
    title: "Commerce Intelligence",
    body: "Understand store activity and workflow outcomes with clear definitions and data-freshness indicators.",
  },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo className="text-navy-900" />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 text-graphite-700 hover:bg-graphite-100">
            Sign in
          </Link>
          <ButtonLink href="/signup">Get started</ButtonLink>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:pt-20">
          <p className="text-sm font-medium text-accent-700">The intelligent operating platform for modern commerce</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-navy-900 sm:text-6xl">
            Commerce, Connected.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-graphite-700">
            Build your store. Connect your ecosystem. Automate your operations. Understand your growth.
          </p>

          <div className="mt-10 grid max-w-3xl gap-4 sm:grid-cols-2">
            <Link
              href="/signup?path=create"
              className="group rounded-[var(--radius-card)] border border-graphite-200 p-6 transition-colors hover:border-navy-900"
            >
              <div className="text-base font-semibold text-navy-900">Create a New Store</div>
              <p className="mt-2 text-sm text-graphite-700">Launch and manage a store on DigiTechzo Commerce.</p>
              <span className="mt-4 inline-block text-sm font-medium text-accent-700 group-hover:underline">
                Create store →
              </span>
            </Link>
            <Link
              href="/signup?path=connect"
              className="group rounded-[var(--radius-card)] border border-graphite-200 p-6 transition-colors hover:border-navy-900"
            >
              <div className="text-base font-semibold text-navy-900">Connect Existing Store</div>
              <p className="mt-2 text-sm text-graphite-700">
                Keep your current website and connect it to automation and intelligence — no migration.
              </p>
              <span className="mt-4 inline-block text-sm font-medium text-accent-700 group-hover:underline">
                Connect store →
              </span>
            </Link>
          </div>
        </section>

        <section className="border-t border-graphite-200 bg-graphite-50">
          <div className="mx-auto grid max-w-6xl gap-6 px-5 py-16 sm:grid-cols-2 lg:grid-cols-4">
            {pillars.map((p) => (
              <div key={p.title}>
                <h2 className="text-sm font-semibold text-navy-900">{p.title}</h2>
                <p className="mt-2 text-sm text-graphite-700">{p.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-5 py-8 text-xs text-graphite-500">
        Early access. Capabilities are listed only when implemented and tested.
      </footer>
    </div>
  );
}
