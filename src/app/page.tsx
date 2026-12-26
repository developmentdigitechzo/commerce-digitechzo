import Link from "@/components/link";
import { Badge, ButtonLink, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { MarketingShell } from "@/components/marketing";
import { IndustryArt, industryHue } from "@/components/marketing/industry-art";
import { LivingStreet } from "@/components/marketing/living-street";
import { tileHue } from "@/components/marketing/look";
import { StatusChip } from "@/components/marketing/sections";
import { Awning, StageBand, StageGlow } from "@/components/marketing/stage";
import { industries } from "@/content/marketing";
import type { SceneName } from "@/lib/page-look";
import css from "@/components/marketing/marketing.module.css";

type Availability = "available" | "early" | "in_development" | "planned";

const availability: Record<Availability, { label: string; tone: "success" | "info" | "warning" | "neutral" }> = {
  available: { label: "Available", tone: "success" },
  early: { label: "Early version", tone: "info" },
  in_development: { label: "In development", tone: "warning" },
  planned: { label: "Planned", tone: "neutral" },
};

/** Only what is implemented and tested is "Available" (same facts as content/marketing/status.ts). Everything else says so. */
const capabilities: { title: string; href: string; body: string; scene: SceneName; span: string; wide?: boolean; state: Availability; note?: string }[] = [
  {
    title: "Store and catalogue",
    href: "/create-store",
    body: "Products with photos, variants, stock levels, categories, a homepage designer, a blog and an industry template.",
    scene: "products",
    span: "lg:col-span-4",
    wide: true,
    state: "available",
  },
  {
    title: "Online orders and counter bills",
    href: "/operations",
    body: "Cash on delivery checkout, counter billing, coupons, delivery zones, invoices and returns.",
    scene: "orders",
    span: "lg:col-span-2",
    state: "available",
    note: "Online payment providers are planned.",
  },
  {
    title: "Connect an existing website",
    href: "/connect-store",
    body: "Keep your custom website. Send events with a key that is shown once; the store shows Connected only after a real event arrives.",
    scene: "connect",
    span: "lg:col-span-2",
    state: "available",
    note: "WooCommerce is an early version. Shopify is planned.",
  },
  {
    title: "Search settings and domains",
    href: "/features",
    body: "Set page titles and descriptions, publish a sitemap, and add your own domain with DNS checks.",
    scene: "globe",
    span: "lg:col-span-4",
    wide: true,
    state: "available",
    note: "Your own domain cannot go live until hosting is chosen.",
  },
  {
    title: "Intelligent automation",
    href: "/roadmap",
    body: "Trigger, condition, delay and action rules that are consent-aware and traceable.",
    scene: "delivery",
    span: "lg:col-span-3",
    state: "in_development",
    note: "The engine is tested. There is no screen to create rules yet, and no message is sent.",
  },
  {
    title: "Commerce intelligence",
    href: "/operations",
    body: "A dashboard and reports built from saved orders only, with CSV download.",
    scene: "money",
    span: "lg:col-span-3",
    state: "available",
    note: "Forecasts are planned.",
  },
];

/** Makes the whole card clickable through its title link (the card is `relative`). */
const stretched = "after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:content-['']";

/** The two journeys carry equal weight: same size, same structure, their own hue. */
const worlds: {
  hue: string;
  title: string;
  body: string;
  cta: string;
  href: string;
  scene: SceneName;
  friends: [SceneName, SceneName];
  points: string[];
  steps: { text: string; scene: SceneName }[];
}[] = [
  {
    hue: "hue-coral",
    title: "Create a New Store",
    body: "Launch and manage a store on DigiTechzo Commerce.",
    cta: "Create store",
    href: "/signup?path=create",
    scene: "shop",
    friends: ["products", "money"],
    points: ["Catalogue, stock and storefront", "Checkout with cash on delivery", "Counter billing on the same stock"],
    steps: [
      { text: "Create a draft store with country, currency and time zone", scene: "settings" },
      { text: "Add products and set checkout, shipping and tax", scene: "products" },
      { text: "Publish when every required step is complete", scene: "shop" },
    ],
  },
  {
    hue: "hue-violet",
    title: "Connect Existing Store",
    body: "Keep your current website. No migration.",
    cta: "Connect store",
    href: "/signup?path=connect",
    scene: "connect",
    friends: ["globe", "orders"],
    points: ["Custom website, or WooCommerce as an early version", "One key, shown once", "Live connection status"],
    steps: [
      { text: "Add your website address and receive a key", scene: "globe" },
      { text: "Send your first event from your website", scene: "delivery" },
      { text: "See the connection turn Connected after a real event", scene: "connect" },
    ],
  },
];

const principles: { title: string; body: string; icon: IconName }[] = [
  { title: "Status you can trust", body: "Work that is only queued is never shown as done. Every status comes from saved data.", icon: "success" },
  { title: "Each workspace kept separate", body: "Stores, keys and events belong to one workspace and are checked on the server for every request.", icon: "lock" },
  { title: "Built for growth in stages", body: "Unbuilt capabilities are labelled Planned. You see what works today, not a promise.", icon: "layers" },
];

const line: { scene: SceneName; hue: string; title: string; sub: string; state: Availability }[] = [
  { scene: "shop", hue: "hue-coral", title: "Your store", sub: "New store on DigiTechzo, or your existing website", state: "available" },
  { scene: "connect", hue: "hue-violet", title: "Event intake", sub: "One event model; duplicates ignored, bad requests refused", state: "available" },
  { scene: "delivery", hue: "hue-marigold", title: "Automation", sub: "Consent-aware rules; no screen or live messages yet", state: "in_development" },
  { scene: "money", hue: "hue-green", title: "Intelligence", sub: "Dashboard and reports from saved orders", state: "available" },
];

const templates = industries.blocks.find((b) => b.kind === "featureGrid");
const h2 = "text-balance text-[clamp(2.25rem,1.3rem+3.8vw,4.5rem)] font-bold leading-[0.98] tracking-[-0.045em] text-navy-900";
const wrap = "mx-auto w-full max-w-6xl px-5";

export default function Home() {
  return (
    <MarketingShell>
      {/* Hero: the street is the message */}
      <section className="relative overflow-hidden bg-navy-950 text-white">
        <StageGlow />
        <Awning className="hue-coral relative" />
        <div className={cx(wrap, "relative grid gap-6 pt-8 sm:pt-12 lg:grid-cols-[1.6fr_1fr] lg:items-end lg:pt-10")}>
          <h1 className="animate-rise-in text-[clamp(3.4rem,1rem+10.5vw,8.25rem)] font-bold leading-[0.88] tracking-[-0.055em]">
            Commerce, <span className="block">Connected.</span>
          </h1>
          <div className="pb-1 lg:pb-3">
            <p className="max-w-md text-lg leading-7 text-graphite-200">
              Build your store or connect the one you have. Sell online and at the counter. See it all in one place.
            </p>
            <div className="stagger mt-5 grid max-w-md grid-cols-1 gap-3 min-[430px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {worlds.map((w) => (
                <Link
                  key={w.href}
                  href={w.href}
                  className={cx(
                    w.hue,
                    "group/door flex min-h-16 items-center gap-2 rounded-2xl bg-hue-soft py-2 pl-2 pr-3 font-bold leading-tight text-navy-900 shadow-e4 transition-transform duration-200 ease-spring hover:-translate-y-1 focus-visible:outline-white active:scale-95",
                  )}
                >
                  <Scene name={w.scene} className="h-12 shrink-0" />
                  <span className="min-w-0 flex-1">{w.title}</span>
                  <Icon name="next" size="sm" className="text-hue-ink transition-transform duration-200 group-hover/door:translate-x-1" />
                </Link>
              ))}
            </div>
          </div>
        </div>
        <LivingStreet className="relative mt-2 block h-[17.5rem] w-full sm:h-[22rem] xl:h-[25rem]" />
      </section>

      <div className={css.wash}>
        {/* Two worlds */}
        <section id="how-it-works" className={cx(wrap, "scroll-mt-20 py-16 sm:py-24")}>
          <h2 className={h2}>
            Two ways to start.
            <br />
            Three steps each.
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-700">Both paths share one workspace, one event model and one automation layer.</p>
          <div className="mt-10 grid gap-5 lg:grid-cols-2">
            {worlds.map((w) => (
              <article key={w.title} className={cx(w.hue, "reveal relative flex flex-col overflow-hidden rounded-[2.25rem] bg-white shadow-e2")}>
                <div className="relative overflow-hidden bg-hue px-6 pb-4 pt-7 sm:px-8">
                  <span aria-hidden="true" className="absolute -left-10 -top-24 h-72 w-72 rounded-full bg-white opacity-20" />
                  <div aria-hidden="true" className="relative mx-auto flex h-48 max-w-md items-end justify-center sm:h-64">
                    <span className="absolute left-0 top-0 animate-float rounded-3xl bg-white p-2 shadow-e3">
                      <Scene name={w.friends[0]} className="h-16 sm:h-24" />
                    </span>
                    <span className="absolute right-0 top-6 animate-float rounded-3xl bg-white p-2 shadow-e3 [animation-delay:1.4s]">
                      <Scene name={w.friends[1]} className="h-16 sm:h-24" />
                    </span>
                    <span className="relative rounded-[2rem] bg-hue-soft p-3 shadow-e4">
                      <Scene name={w.scene} className="h-32 sm:h-44" />
                    </span>
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-6 sm:p-8">
                  <h3 className="text-[1.75rem] font-bold leading-none tracking-[-0.035em] text-navy-900 sm:text-[2.25rem]">{w.title}</h3>
                  <p className="mt-3 text-lg leading-7 text-graphite-700">{w.body}</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {w.points.map((pt) => (
                      <li key={pt} className="inline-flex items-center gap-1.5 rounded-full bg-hue-soft px-3 py-1.5 text-sm font-semibold text-hue-ink">
                        <Icon name="check" size="sm" />
                        {pt}
                      </li>
                    ))}
                  </ul>
                  <div className="relative mt-7">
                  <span aria-hidden="true" className="absolute bottom-8 left-[2.2rem] top-8 border-l-4 border-dotted border-hue opacity-60" />
                  <ol className="relative grid gap-4">
                    {w.steps.map((st, i) => (
                      <li key={st.text} className="relative flex items-center gap-4">
                        <span className="flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center rounded-3xl bg-hue-soft">
                          <Scene name={st.scene} className="h-12" />
                        </span>
                        <span className="text-4xl font-bold tabular tracking-[-0.05em] text-hue-ink">{i + 1}</span>
                        <span className="text-[0.9375rem] font-medium leading-6 text-graphite-900">{st.text}</span>
                      </li>
                    ))}
                  </ol>
                  </div>
                  <ButtonLink href={w.href} size="lg" className="mt-8 w-full rounded-2xl text-base font-semibold">
                    {w.cta}
                    <Icon name="next" size="sm" />
                  </ButtonLink>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Capabilities bento */}
        <section id="capabilities" className={cx(wrap, "scroll-mt-20 pb-16 sm:pb-24")}>
          <h2 className={cx(h2, "max-w-4xl")}>What works today, clearly labelled.</h2>
          <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-700">Every capability shows its real state. Planned work is marked as planned, never as finished.</p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {capabilities.map((c, i) => (
              <li
                key={c.title}
                className={cx(
                  tileHue(i),
                  c.span,
                  "reveal group/tile relative isolate flex min-h-80 flex-col overflow-hidden rounded-[2.25rem] bg-white p-6 shadow-e2 transition-transform duration-300 ease-spring hover:-translate-y-1.5 sm:p-7",
                )}
              >
                <span aria-hidden="true" className={cx("absolute -z-10 rounded-full bg-hue transition-transform duration-500 ease-spring group-hover/tile:scale-110", c.wide ? "-bottom-28 -right-14 h-60 w-60 lg:-bottom-32 lg:-right-16 lg:h-[26rem] lg:w-[26rem]" : "-bottom-28 -right-14 h-60 w-60")} />
                <div className={cx(c.wide && "lg:max-w-[52%]")}>
                  <Badge tone={availability[c.state].tone}>{availability[c.state].label}</Badge>
                  <h3 className={cx("mt-3 font-bold leading-[1.05] tracking-[-0.03em] text-navy-900", c.wide ? "text-[1.75rem] sm:text-4xl" : "text-[1.625rem]")}>
                    <Link href={c.href} className={stretched}>{c.title}</Link>
                  </h3>
                  <p className="mt-2 text-[0.9375rem] leading-6 text-graphite-700">{c.body}</p>
                  {c.note && <p className="mt-2 text-[0.8125rem] font-medium leading-5 text-graphite-600">{c.note}</p>}
                </div>
                <span className={cx("relative mt-6 self-end rounded-[1.75rem] bg-hue-soft p-2 shadow-e2", c.wide ? "sm:mt-auto lg:-mt-28" : "sm:mt-auto")}>
                  <Scene name={c.scene} className={c.wide ? "h-28 sm:h-48" : "h-28"} />
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* One line through everything */}
        <section aria-label="Platform foundation" className={cx(wrap, "pb-16 sm:pb-24")}>
          <figure className="relative overflow-hidden rounded-[2.25rem] bg-navy-950 px-5 py-8 text-white shadow-e4 sm:px-10 sm:py-12">
            <StageGlow />
            <figcaption className="relative max-w-2xl text-[clamp(1.75rem,1.2rem+2.4vw,3rem)] font-bold leading-[1.02] tracking-[-0.04em]">One foundation for both paths</figcaption>
            <p className="relative mt-3 text-sm text-graphite-200">Workspace · Events · Automation · Intelligence</p>
            <div className="relative mt-10">
              <svg aria-hidden="true" viewBox="0 0 1000 80" preserveAspectRatio="none" className="absolute inset-x-0 top-6 hidden h-20 w-full lg:block">
                <path d="M0 40C120 -10 180 90 300 40S520 -10 620 40 860 90 1000 40" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="3" strokeDasharray="2 12" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="animate-dash" />
              </svg>
              <span aria-hidden="true" className="absolute bottom-10 left-[3.4rem] top-10 border-l-4 border-dotted border-white/40 lg:hidden" />
              <ol className="relative grid gap-6 lg:grid-cols-4">
                {line.map((n) => (
                  <li key={n.title} className={cx(n.hue, "flex items-center gap-5 lg:flex-col lg:items-start lg:gap-4")}>
                    <span className="flex h-28 w-28 shrink-0 items-center justify-center rounded-full bg-hue-soft shadow-e4 ring-8 ring-navy-950 lg:h-32 lg:w-32">
                      <Scene name={n.scene} className="h-16 lg:h-20" />
                    </span>
                    <span>
                      <span className="block text-xl font-bold tracking-[-0.02em]">{n.title}</span>
                      <span className="mt-1 block text-sm leading-6 text-graphite-200">{n.sub}</span>
                      <span className={cx("mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", n.state === "planned" ? "bg-white/15 text-white" : "bg-hue-soft text-hue-ink")}>{availability[n.state].label}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </figure>
        </section>

        {/* Industries */}
        {templates && templates.kind === "featureGrid" && (
          <section className={cx(wrap, "pb-16 sm:pb-24")}>
            <h2 className={h2}>{industries.hero.title}</h2>
            <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-700">{industries.hero.note}</p>
            <ul className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-6">
              {templates.items.map((it) => (
                <li key={it.title} className={cx(industryHue(it.title), "reveal relative flex flex-col items-center rounded-[1.75rem] bg-white px-3 pb-5 pt-3 text-center shadow-e1 transition-transform duration-300 ease-spring hover:-translate-y-1.5 hover:rotate-1")}>
                  <span className="flex w-full items-center justify-center rounded-[1.35rem] bg-hue-soft py-4">
                    <IndustryArt name={it.title} className="h-20 sm:h-24" />
                  </span>
                  <Link href={it.href ?? "/industries"} className={cx(stretched, "mb-3 mt-3 text-[0.9375rem] font-bold leading-5 text-navy-900")}>{it.title}</Link>
                  {it.status && <StatusChip status={it.status} className="mt-auto" />}
                </li>
              ))}
            </ul>
            <ButtonLink href="/industries" variant="secondary" size="lg" className="mt-6 rounded-2xl font-semibold">
              See industries
              <Icon name="next" size="sm" />
            </ButtonLink>
          </section>
        )}

        {/* Principles */}
        <section className={cx(wrap, "pb-20 sm:pb-28")}>
          <ul className="grid gap-4 md:grid-cols-3">
            {principles.map((p, i) => (
              <li key={p.title} className={cx(["hue-green", "hue-sky", "hue-violet"][i], "reveal rounded-[2rem] bg-white p-6 shadow-e1")}>
                <span className={cx(css.sticker, "flex h-16 w-16 items-center justify-center rounded-[1.35rem] bg-hue text-navy-900")}>
                  <Icon name={p.icon} size="xl" />
                </span>
                <h3 className="mt-5 text-xl font-bold tracking-[-0.02em] text-navy-900">{p.title}</h3>
                <p className="mt-1.5 text-[0.9375rem] leading-6 text-graphite-700">{p.body}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <StageBand>
        <h2 className="text-balance text-[clamp(2.5rem,1.4rem+4vw,4.5rem)] font-bold leading-[0.98] tracking-[-0.045em]">Start with the path that fits your business.</h2>
        <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-200">Create an account in minutes. Early access is open now.</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/signup" size="lg" variant="secondary" className="min-h-14 rounded-2xl border-transparent text-base font-semibold focus-visible:!outline-offset-4">
            Create account
          </ButtonLink>
          <ButtonLink href="/pricing" size="lg" variant="ghost" className="min-h-14 rounded-2xl border-2 border-white text-base font-semibold text-white hover:bg-white/10 hover:text-white">
            See pricing
          </ButtonLink>
        </div>
      </StageBand>
    </MarketingShell>
  );
}
