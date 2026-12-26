import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { COMPANY } from "@/content/marketing/company";
import { COMMON } from "@/content/marketing/site";
import type { Block, MarketingPageContent } from "@/content/marketing/types";
import { hueClass } from "@/lib/page-look";
import { marketingLook, tileHue } from "./look";
import { Scene } from "@/components/art";
import { jsonLdString, pageJsonLd, siteBaseUrl } from "./metadata";
import { CapabilityGroups, CodeSample, ComparisonTable, CtaBand, Faq, FeatureGrid, Hero, Notice, Section, SectionHeading, SplitFeature, StatusLegend, Steps, container, textLink } from "./sections";
import { Visual } from "./visuals";

function Breadcrumb({ content }: { content: MarketingPageContent }) {
  if (!content.parents?.length) return null;
  const trail = [{ href: "/", label: COMMON.home }, ...content.parents];
  return (
    <nav aria-label={COMMON.breadcrumbLabel} className="mb-6">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-graphite-700">
        {trail.map((t) => (
          <li key={t.href} className="flex items-center gap-1">
            <Link href={t.href} className="inline-flex min-h-11 items-center hover:underline">
              {t.label}
            </Link>
            <Icon name="separator" size="sm" className="text-graphite-400" />
          </li>
        ))}
        <li aria-current="page" className="text-graphite-900">
          {content.meta.title}
        </li>
      </ol>
    </nav>
  );
}

function ContactDetails({ block }: { block: Extract<Block, { kind: "contactDetails" }> }) {
  const tile = "relative overflow-hidden rounded-[var(--radius-panel)] bg-hue-soft p-6";
  const link = "inline-flex min-h-11 items-center text-lg font-bold text-hue-ink underline-offset-4 hover:underline";
  return (
    <>
      <SectionHeading title={block.title} intro={block.intro} className="mb-10" />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className={`${tile} hue-coral`}>
          <Scene name="writing" className="mb-3 h-24" />
          <h3 className="text-sm font-semibold text-graphite-700">{block.emailLabel}</h3>
          <a href={`mailto:${COMPANY.email}`} className={link}>
            {COMPANY.email}
          </a>
        </div>
        <div className={`${tile} hue-violet`}>
          <Scene name="customers" className="mb-3 h-24" />
          <h3 className="text-sm font-semibold text-graphite-700">{block.phoneLabel}</h3>
          <ul>
            {COMPANY.phones.map((p) => (
              <li key={p.tel}>
                <a href={`tel:${p.tel}`} className={link}>
                  {p.display}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${tile} hue-sky`}>
          <Scene name="globe" className="mb-3 h-24" />
          <h3 className="text-sm font-semibold text-graphite-700">{block.websiteLabel}</h3>
          <a href={COMPANY.website.href} rel="noopener" className={link}>
            {COMPANY.website.label}
            <Icon name="external" size="sm" className="ml-1.5" />
          </a>
        </div>
      </div>
      <h3 className="mb-4 mt-12 text-2xl font-bold tracking-[-0.02em] text-navy-900">{block.officesLabel}</h3>
      <div className="grid gap-5 sm:grid-cols-2">
        {COMPANY.addresses.map((a, i) => (
          <div key={a.label} className={`${tile} ${tileHue(i + 4)}`}>
            <Icon name="address" size="xl" className="mb-3 animate-bob text-hue-ink" />
            <h4 className="text-base font-semibold text-navy-900">{a.label}</h4>
            <address className="mt-2 text-base not-italic text-graphite-700">
              {a.lines.map((l) => (
                <span key={l} className="block">
                  {l}
                </span>
              ))}
            </address>
          </div>
        ))}
      </div>
    </>
  );
}

function renderBlock(block: Block, i: number) {
  switch (block.kind) {
    case "featureGrid":
      return (
        <Section key={i} tone={block.tone}>
          <SectionHeading eyebrow={block.eyebrow} title={block.title} intro={block.intro} className="mb-10" />
          <FeatureGrid items={block.items} columns={block.columns} />
        </Section>
      );
    case "split":
      return (
        <Section key={i} tone={block.tone}>
          <SplitFeature eyebrow={block.eyebrow} title={block.title} body={block.body} bullets={block.bullets} reverse={block.reverse} link={block.link} visual={<Visual id={block.visual} />} />
        </Section>
      );
    case "steps":
      return (
        <Section key={i} tone={block.tone}>
          <SectionHeading eyebrow={block.eyebrow} title={block.title} intro={block.intro} className="mb-10" />
          <Steps items={block.items} />
        </Section>
      );
    case "capabilities":
      return (
        <Section key={i} tone={block.tone}>
          <SectionHeading eyebrow={block.eyebrow} title={block.title} intro={block.intro} className="mb-8" />
          {block.showLegend ? (
            <div className="mb-6">
              <StatusLegend title={COMMON.legendTitle} />
            </div>
          ) : null}
          <CapabilityGroups groups={block.groups} />
        </Section>
      );
    case "comparison":
      return (
        <Section key={i} tone={block.tone}>
          <SectionHeading eyebrow={block.eyebrow} title={block.title} intro={block.intro} className="mb-10" />
          <ComparisonTable caption={block.caption} columns={block.columns} rows={block.rows} />
        </Section>
      );
    case "faq":
      return (
        <Section key={i} tone={block.tone}>
          <SectionHeading title={block.title} intro={block.intro} className="mb-8" />
          <Faq items={block.items} />
        </Section>
      );
    case "prose":
      return (
        <Section key={i} tone={block.tone}>
          <div className="max-w-3xl">
            <h2 className="text-balance text-[clamp(2rem,1.3rem+2.6vw,3.25rem)] font-bold leading-[1.04] tracking-[-0.035em] text-navy-900">{block.title}</h2>
            {block.paragraphs?.map((p) => (
              <p key={p} className="mt-4 text-pretty text-lg text-graphite-700">
                {p}
              </p>
            ))}
            {block.bullets ? (
              <ul className="mt-6 grid gap-2">
                {block.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-3 rounded-2xl bg-white px-4 py-3 text-base text-graphite-900 shadow-e1 ring-1 ring-graphite-200/70">
                    <span aria-hidden="true" className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-hue" />
                    {b}
                  </li>
                ))}
              </ul>
            ) : null}
            {block.placeholder ? <p className="mt-4 text-base text-graphite-500">{block.placeholder}</p> : null}
          </div>
        </Section>
      );
    case "notice":
      return (
        <div key={i} className={`${container} pt-10`}>
          <div className="max-w-3xl">
            <Notice title={block.title} body={block.body} />
          </div>
        </div>
      );
    case "document":
      return (
        <div key={i} className={`${container} pb-20`}>
          <article className="max-w-3xl">
            <p className="text-sm text-graphite-500">{block.updated}</p>
            {block.sections.map((s) => (
              <section key={s.title} className="mt-10">
                <h2 className="text-2xl font-semibold tracking-tight text-navy-900">{s.title}</h2>
                {s.paragraphs?.slice(0, s.bullets ? 1 : undefined).map((p) => (
                  <p key={p} className="mt-3 text-base leading-7 text-graphite-700">
                    {p}
                  </p>
                ))}
                {s.bullets ? (
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-7 text-graphite-700">
                    {s.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                ) : null}
                {s.bullets
                  ? s.paragraphs?.slice(1).map((p) => (
                      <p key={p} className="mt-3 text-base leading-7 text-graphite-700">
                        {p}
                      </p>
                    ))
                  : null}
              </section>
            ))}
          </article>
        </div>
      );
    case "contactDetails":
      return (
        <Section key={i}>
          <ContactDetails block={block} />
        </Section>
      );
    case "code":
      return (
        <Section key={i} tone={block.tone} id={block.eyebrow === "Event API" ? "event-api" : undefined}>
          <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <SectionHeading eyebrow={block.eyebrow} title={block.title} intro={block.body} />
              {block.link ? (
                <Link href={block.link.href} className={`${textLink} mt-4`}>
                  {block.link.label}
                  <Icon name="next" size="sm" />
                </Link>
              ) : null}
            </div>
            <div className="min-w-0">
              <CodeSample label={block.codeLabel} code={block.code} />
            </div>
          </div>
        </Section>
      );
  }
}

/** Renders one marketing page from its content module: hero, blocks, structured data and the closing call to action. */
export function MarketingPage({ content }: { content: MarketingPageContent }) {
  const base = siteBaseUrl();
  const look = marketingLook(content.meta.path);
  return (
    <div className={hueClass[look.hue]}>
      {pageJsonLd(content, base).map((d, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(d) }} />
      ))}
      <Hero
        eyebrow={content.hero.eyebrow}
        title={content.hero.title}
        scene={look.scene}
        lead={content.hero.lead}
        note={content.hero.note}
        showCtas={!content.hero.hideCtas}
        visual={content.hero.visual ? <Visual id={content.hero.visual} /> : undefined}
        breadcrumb={<Breadcrumb content={content} />}
      />
      {content.blocks.map(renderBlock)}
      <CtaBand />
    </div>
  );
}
