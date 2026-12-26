import Link from "@/components/link";
import type { ReactNode } from "react";
import { Scene } from "@/components/art";
import { Icon, type IconName } from "@/components/icons";
import { CTA_BAND, PRIMARY_CTAS } from "@/content/marketing/site";
import { STATUS_LABEL, STATUS_MEANING, STATUS_ORDER } from "@/content/marketing/status";
import type { CapabilityGroup, CapabilityStatus, ComparisonCell, FeatureItem } from "@/content/marketing/types";
import type { SceneName } from "@/lib/page-look";
import { IndustryArt, hasIndustryArt, industryHue } from "./industry-art";
import { bento, sceneForIcon, tileHue } from "./look";
import css from "./marketing.module.css";
import { Awning, StageBand } from "./stage";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export const container = "mx-auto w-full max-w-6xl px-5";
const press = "transition-[transform,background-color] duration-200 ease-spring active:scale-95";
const primaryBtn = `inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-navy-900 px-6 text-base font-semibold text-white hover:bg-navy-800 ${press}`;
const secondaryBtn = `inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-navy-900 bg-white px-6 text-base font-semibold text-navy-900 hover:bg-graphite-50 ${press}`;
const textLink = "inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent-700 underline-offset-4 hover:underline";

/* ---------- Status chip ---------- */

const chipTone: Record<CapabilityStatus, string> = {
  available: "bg-success-50 text-success-700",
  early: "bg-info-50 text-info-700",
  in_development: "bg-warning-50 text-warning-700",
  planned: "bg-graphite-100 text-graphite-700",
};
const chipDot: Record<CapabilityStatus, string> = {
  available: "bg-success-700",
  early: "bg-info-700",
  in_development: "bg-warning-700",
  planned: "border border-graphite-500 bg-transparent",
};

/** Truthful capability label: Available, Early version, In development or Planned. Meaning is carried by text, not colour. */
export function StatusChip({ status, className }: { status: CapabilityStatus; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", chipTone[status], className)}>
      <span aria-hidden="true" className={cx("h-1.5 w-1.5 rounded-full", chipDot[status])} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function StatusLegend({ title }: { title: string }) {
  return (
    <div className="rounded-[var(--radius-card)] bg-white p-5 shadow-e1">
      <p className="text-sm font-bold text-navy-900">{title}</p>
      <dl className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STATUS_ORDER.map((s) => (
          <div key={s}>
            <dt>
              <StatusChip status={s} />
            </dt>
            <dd className="mt-1.5 text-sm text-graphite-700">{STATUS_MEANING[s]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ---------- Section scaffolding ---------- */

/** `muted` paints the section in the soft hue of the page. */
export function Section({ tone = "plain", id, children, className }: { tone?: "plain" | "muted"; id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cx("scroll-mt-16 py-16 sm:py-24", tone === "muted" ? "bg-hue-soft" : "bg-white", className)}>
      <div className={container}>{children}</div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, intro, className }: { eyebrow?: string; title: string; intro?: string; className?: string }) {
  return (
    <div className={cx("max-w-3xl", className)}>
      {eyebrow ? <p className="text-sm font-bold text-hue-ink">{eyebrow}</p> : null}
      <h2 className={cx("text-balance text-[clamp(2rem,1.3rem+2.6vw,3.25rem)] font-bold leading-[1.04] tracking-[-0.035em] text-navy-900", eyebrow && "mt-2")}>{title}</h2>
      {intro ? <p className="mt-4 text-pretty text-base leading-7 text-graphite-700 sm:text-lg">{intro}</p> : null}
    </div>
  );
}

/** The two equal primary actions. Every marketing page ends with them. */
export function PrimaryCtas({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  return (
    <div className={cx("flex flex-col gap-3 sm:flex-row sm:flex-wrap", className)}>
      <Link
        href={PRIMARY_CTAS.create.href}
        className={onDark ? `inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-white px-6 text-base font-semibold text-navy-900 hover:bg-graphite-100 focus-visible:!outline-offset-4 ${press}` : primaryBtn}
      >
        {PRIMARY_CTAS.create.label}
        <Icon name="next" size="sm" />
      </Link>
      <Link
        href={PRIMARY_CTAS.connect.href}
        className={onDark ? `inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-white px-6 text-base font-semibold text-white hover:bg-white/10 ${press}` : secondaryBtn}
      >
        {PRIMARY_CTAS.connect.label}
        <Icon name="next" size="sm" />
      </Link>
    </div>
  );
}

/* ---------- Hero ---------- */

/** Page hero in the page's own hue: awning on top, oversized title, and the page's scene as a sticker on the product frame. */
export function Hero({
  eyebrow,
  title,
  lead,
  note,
  visual,
  scene,
  showCtas = true,
  breadcrumb,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  note?: string;
  visual?: ReactNode;
  scene: SceneName;
  showCtas?: boolean;
  breadcrumb?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden bg-hue-soft">
      <Awning />
      <span aria-hidden="true" className="absolute -right-24 top-10 h-[26rem] w-[26rem] rounded-full bg-hue opacity-25 sm:h-[40rem] sm:w-[40rem]" />
      <div className={cx(container, "relative pb-14 pt-6 sm:pb-20 sm:pt-10")}>
        {breadcrumb}
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="text-sm font-bold text-hue-ink">{eyebrow}</p>
            <h1 className="mt-3 text-balance text-[clamp(2.75rem,1.6rem+4.6vw,5rem)] font-bold leading-[0.98] tracking-[-0.045em] text-navy-900">{title}</h1>
            <p className="mt-5 max-w-xl text-pretty text-lg leading-8 text-graphite-700">{lead}</p>
            {showCtas ? <PrimaryCtas className="mt-8" /> : null}
            {note ? (
              <p className="mt-5 flex max-w-xl items-start gap-2 text-sm text-graphite-700">
                <Icon name="info" size="sm" className="mt-0.5 shrink-0" />
                <span>{note}</span>
              </p>
            ) : null}
          </div>
          {visual ? (
            <div className="relative min-w-0 pt-16 lg:pt-10">
              <span aria-hidden="true" className="absolute -top-2 right-2 z-10 animate-float rounded-3xl bg-white p-2 shadow-e3 lg:-top-10 lg:right-[-1rem]">
                <Scene name={scene} className="h-24 lg:h-32" />
              </span>
              <div className="animate-rise-in lg:-rotate-1">{visual}</div>
            </div>
          ) : (
            <Scene name={scene} className="mx-auto h-52 animate-pop sm:h-72 lg:h-96" />
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------- Feature grid ---------- */

/** Icon as a tilted sticker, for ideas without their own scene. */
function Sticker({ name, className }: { name: IconName; className?: string }) {
  return (
    <span aria-hidden="true" className={cx(css.sticker, "flex h-20 w-20 items-center justify-center rounded-[1.6rem] bg-hue text-navy-900 shadow-e2 sm:h-24 sm:w-24", className)}>
      <Icon name={name} size="xl" className="scale-150" />
    </span>
  );
}

/** Picks the drawing of each tile once, so a grid never repeats a scene. */
function tileArt(items: FeatureItem[]) {
  const used = new Set<SceneName>();
  return items.map((it) => {
    const scene = it.icon ? sceneForIcon[it.icon] : undefined;
    if (!scene || used.has(scene)) return { scene: undefined, icon: it.icon ?? ("star" as IconName) };
    used.add(scene);
    return { scene, icon: undefined };
  });
}

/** Bento of coloured tiles: one hue and one moving drawing per idea, widths that vary. */
export function FeatureGrid({ items, headingLevel = "h3" }: { items: FeatureItem[]; columns?: 2 | 3; headingLevel?: "h2" | "h3" }) {
  const H = headingLevel;
  const industries = items.every((it) => hasIndustryArt(it.title));
  const art = tileArt(items);
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
      {items.map((it, i) => {
        const { span, wide } = industries ? { span: "lg:col-span-2", wide: false } : bento(items.length, i);
        const picture = industries ? (
          <IndustryArt name={it.title} className="h-32 sm:h-36" />
        ) : art[i]!.scene ? (
          <Scene name={art[i]!.scene!} className={cx("h-28", wide ? "sm:h-44" : "sm:h-36")} />
        ) : (
          <Sticker name={art[i]!.icon!} className="m-3" />
        );
        return (
          <li
            key={it.title}
            className={cx(
              industries ? industryHue(it.title) : tileHue(i),
              span,
              "reveal group/tile relative isolate flex min-h-64 flex-col overflow-hidden rounded-[var(--radius-panel)] bg-hue-soft p-6",
              // Only a card that goes somewhere lifts; its link then covers the whole card.
              it.href && it.linkLabel && "transition-transform duration-300 ease-spring hover:-translate-y-1",
            )}
          >
            <span aria-hidden="true" className="absolute -bottom-16 -right-12 -z-10 h-52 w-52 rounded-full bg-hue opacity-25 transition-transform duration-500 ease-spring group-hover/tile:scale-125" />
            <div>
              {it.status ? <StatusChip status={it.status} className="mb-3" /> : null}
              <H className={cx("font-bold leading-tight tracking-[-0.02em] text-navy-900", wide ? "text-2xl sm:text-[1.75rem]" : "text-xl")}>{it.title}</H>
              <p className={cx("mt-2 text-[0.9375rem] leading-6 text-graphite-700", wide && "lg:max-w-[60%]")}>{it.body}</p>
              {it.href && it.linkLabel ? (
                <Link href={it.href} aria-label={`${it.linkLabel}: ${it.title}`} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-hue-ink underline-offset-4 after:absolute after:inset-0 after:z-10 after:content-[''] hover:underline">
                  {it.linkLabel}
                  <Icon name="next" size="sm" className="transition-transform duration-200 group-hover/tile:translate-x-1" />
                </Link>
              ) : null}
            </div>
            <div className={cx("relative mt-auto self-end", wide && "lg:-mt-24")}>{picture}</div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Split feature ---------- */

export function SplitFeature({
  eyebrow,
  title,
  body,
  bullets,
  visual,
  reverse,
  link,
}: {
  eyebrow?: string;
  title: string;
  body: string;
  bullets?: { text: string; status?: CapabilityStatus }[];
  visual: ReactNode;
  reverse?: boolean;
  link?: { href: string; label: string };
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className={reverse ? "lg:order-2" : ""}>
        <SectionHeading eyebrow={eyebrow} title={title} intro={body} />
        {bullets && bullets.length > 0 ? (
          <ul className="mt-6 grid gap-2">
            {bullets.map((b) => (
              <li key={b.text} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-white px-4 py-3 shadow-e1 ring-1 ring-graphite-200/70">
                <span className="flex min-w-0 flex-1 basis-56 items-start gap-2 text-base text-graphite-900">
                  {b.status === "planned" || b.status === "in_development" ? (
                    <span aria-hidden="true" className="mt-2 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <span className="h-1.5 w-1.5 rounded-full bg-graphite-400" />
                    </span>
                  ) : (
                    <Icon name="check" size="sm" className="mt-1 shrink-0 text-hue-ink" />
                  )}
                  {b.text}
                </span>
                {b.status ? <StatusChip status={b.status} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {link ? (
          <Link href={link.href} className={cx(textLink, "mt-4")}>
            {link.label}
            <Icon name="next" size="sm" />
          </Link>
        ) : null}
      </div>
      <div className={cx("min-w-0", reverse ? "lg:order-1" : "")}>{visual}</div>
    </div>
  );
}

/* ---------- Steps ---------- */

/** Stops on one thread: numbered, coloured, joined by the moving dashes. */
export function Steps({ items }: { items: { title: string; body: string; status?: CapabilityStatus }[] }) {
  return (
    <ol className={cx("relative grid gap-4 sm:grid-cols-2", items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
      {items.map((s, i) => (
        <li key={s.title} className={cx(tileHue(i), "reveal relative flex flex-col rounded-[var(--radius-panel)] bg-white p-6 pt-5 shadow-e1")}>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-hue-soft text-[1.75rem] font-bold tracking-[-0.04em] text-hue-ink">
              {i + 1}
            </span>
            <svg aria-hidden="true" viewBox="0 0 200 12" preserveAspectRatio="none" className="h-3 w-0 flex-1">
              <path d="M2 6h196" stroke="var(--h)" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 18" className="animate-dash" vectorEffect="non-scaling-stroke" />
            </svg>
            {s.status ? <StatusChip status={s.status} /> : null}
          </div>
          <h3 className="mt-4 text-xl font-bold tracking-[-0.02em] text-navy-900">
            <span className="sr-only">Step {i + 1}: </span>
            {s.title}
          </h3>
          <p className="mt-2 text-[0.9375rem] leading-6 text-graphite-700">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/* ---------- Capability list ---------- */

/** One shelf per group: coloured label with its scene on the left, the honest rows on the right. */
export function CapabilityGroups({ groups }: { groups: CapabilityGroup[] }) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g, gi) => {
        const scene = g.icon ? sceneForIcon[g.icon] : undefined;
        return (
          <div key={g.title} id={g.id} className={cx(tileHue(gi), "reveal grid scroll-mt-24 overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e1 lg:grid-cols-[19rem_1fr]")}>
            <div className="relative flex items-center justify-between gap-4 overflow-hidden bg-hue-soft p-5 sm:p-6 lg:flex-col lg:items-start lg:justify-start">
              <span aria-hidden="true" className="absolute -bottom-14 -right-10 h-40 w-40 rounded-full bg-hue opacity-25" />
              <div className="relative">
                <h3 className="text-xl font-bold leading-tight tracking-[-0.02em] text-navy-900">{g.title}</h3>
                {g.summary ? <p className="mt-1.5 text-sm leading-6 text-graphite-700">{g.summary}</p> : null}
              </div>
              <span className="relative shrink-0 lg:mt-auto lg:self-end">
                {scene ? <Scene name={scene} className="h-20 sm:h-24 lg:h-32" /> : <Sticker name={g.icon ?? "star"} className="!h-16 !w-16 lg:!h-20 lg:!w-20" />}
              </span>
            </div>
            <ul className="divide-y divide-graphite-150 px-5 sm:px-6">
              {g.rows.map((r) => (
                <li key={r.name} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-graphite-900">{r.name}</p>
                    <p className="mt-0.5 text-sm leading-6 text-graphite-700">{r.detail}</p>
                  </div>
                  <StatusChip status={r.status} className="self-start" />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Comparison table ---------- */

function Cell({ cell }: { cell: ComparisonCell }) {
  return typeof cell === "string" ? <>{cell}</> : <StatusChip status={cell.status} />;
}

/** Real table from `sm`; stacked cards on phones so nothing scrolls sideways. */
export function ComparisonTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: { label: string; cells: ComparisonCell[] }[] }) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 ring-1 ring-graphite-200/70 sm:block">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-navy-900 text-sm text-white">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="px-6 py-4 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-graphite-200">
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row" className="px-6 py-4 align-top text-base font-medium text-graphite-900">
                  {r.label}
                </th>
                {r.cells.map((c, i) => (
                  <td key={i} className="px-6 py-4 align-top text-sm text-graphite-700">
                    <Cell cell={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-3 sm:hidden" aria-label={caption}>
        {rows.map((r) => (
          <li key={r.label} className="rounded-[var(--radius-card)] bg-white p-4 shadow-e1 ring-1 ring-graphite-200/70">
            <p className="text-base font-medium text-graphite-900">{r.label}</p>
            <dl className="mt-2 flex flex-col gap-2">
              {r.cells.map((c, i) => (
                <div key={i}>
                  <dt className="text-xs font-medium text-graphite-500">{columns[i + 1]}</dt>
                  <dd className="mt-0.5 text-sm text-graphite-700">
                    <Cell cell={c} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/* ---------- FAQ ---------- */

/** Questions as speech bubbles; native details, no script. */
export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {items.map((f, i) => (
        <details key={f.q} className={cx(tileHue(i), "group rounded-[1.5rem] rounded-bl-md bg-white shadow-e1 ring-1 ring-graphite-200/70 open:bg-hue-soft open:ring-transparent")}>
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-[1.5rem] px-5 py-3 text-base font-bold text-navy-900 [&::-webkit-details-marker]:hidden">
            {f.q}
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hue-soft text-hue-ink transition-transform duration-300 ease-spring group-open:rotate-180 group-open:bg-white">
              <Icon name="expand" />
            </span>
          </summary>
          <p className="px-5 pb-5 text-base leading-7 text-graphite-700">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

/* ---------- Notice, code, CTA band ---------- */

export function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-[var(--radius-card)] border border-warning-700/30 bg-warning-50 p-5">
      <Icon name="info" className="mt-0.5 shrink-0 text-warning-700" />
      <div>
        <p className="text-base font-semibold text-graphite-900">{title}</p>
        <p className="mt-1 text-sm text-graphite-700">{body}</p>
      </div>
    </div>
  );
}

export function CodeSample({ label, code }: { label: string; code: string }) {
  return (
    <figure className="overflow-hidden rounded-[1.5rem] border border-navy-800 bg-navy-950 shadow-e4">
      <figcaption className="border-b border-white/10 px-4 py-2.5 font-mono text-xs text-graphite-300">{label}</figcaption>
      <pre tabIndex={0} aria-label={label} className="on-dark overflow-x-auto p-4 font-mono text-xs leading-relaxed text-graphite-100 sm:text-sm">
        {code}
      </pre>
    </figure>
  );
}

export function CtaBand() {
  return (
    <StageBand titleId="cta-band-title">
      <h2 id="cta-band-title" className="text-balance text-[clamp(2.25rem,1.4rem+3.4vw,4rem)] font-bold leading-[1] tracking-[-0.04em] text-white">
        {CTA_BAND.title}
      </h2>
      <p className="mt-5 max-w-xl text-lg leading-8 text-graphite-200">{CTA_BAND.body}</p>
      <PrimaryCtas onDark className="mt-8" />
      <p className="mt-5 max-w-xl text-sm text-graphite-300">{CTA_BAND.note}</p>
    </StageBand>
  );
}

export { textLink };
