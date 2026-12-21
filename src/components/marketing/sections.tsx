import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { CTA_BAND, PRIMARY_CTAS } from "@/content/marketing/site";
import { STATUS_LABEL, STATUS_MEANING, STATUS_ORDER } from "@/content/marketing/status";
import type { CapabilityGroup, CapabilityStatus, ComparisonCell, FeatureItem } from "@/content/marketing/types";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export const container = "mx-auto w-full max-w-6xl px-5";
const primaryBtn =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-navy-900 px-5 text-base font-medium text-white transition-colors hover:bg-navy-800";
const secondaryBtn =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-graphite-300 bg-white px-5 text-base font-medium text-navy-900 transition-colors hover:bg-graphite-100";
const textLink = "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent-700 hover:underline";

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
    <div className="rounded-xl border border-graphite-200 bg-white p-4 sm:p-5">
      <p className="text-sm font-semibold text-navy-900">{title}</p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

export function Section({ tone = "plain", id, children, className }: { tone?: "plain" | "muted"; id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cx("scroll-mt-16 border-t border-graphite-200 py-16 sm:py-24", tone === "muted" ? "bg-graphite-50" : "bg-white", className)}>
      <div className={container}>{children}</div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, intro, className }: { eyebrow?: string; title: string; intro?: string; className?: string }) {
  return (
    <div className={cx("max-w-3xl", className)}>
      {eyebrow ? <p className="text-sm font-semibold text-accent-700">{eyebrow}</p> : null}
      <h2 className={cx("text-balance text-3xl font-semibold tracking-tight text-navy-900 sm:text-4xl", eyebrow && "mt-2")}>{title}</h2>
      {intro ? <p className="mt-4 text-pretty text-base text-graphite-700 sm:text-lg">{intro}</p> : null}
    </div>
  );
}

/** The two equal primary actions. Every marketing page ends with them. */
export function PrimaryCtas({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  return (
    <div className={cx("flex flex-col gap-3 sm:flex-row", className)}>
      <Link
        href={PRIMARY_CTAS.create.href}
        className={onDark ? "inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-white px-5 text-base font-medium text-navy-900 transition-colors hover:bg-graphite-100" : primaryBtn}
      >
        {PRIMARY_CTAS.create.label}
        <Icon name="next" size="sm" />
      </Link>
      <Link
        href={PRIMARY_CTAS.connect.href}
        className={onDark ? "inline-flex min-h-12 items-center justify-center gap-2 rounded-md border border-white/40 px-5 text-base font-medium text-white transition-colors hover:bg-white/10" : secondaryBtn}
      >
        {PRIMARY_CTAS.connect.label}
        <Icon name="next" size="sm" />
      </Link>
    </div>
  );
}

/* ---------- Hero ---------- */

export function Hero({
  eyebrow,
  title,
  lead,
  note,
  visual,
  showCtas = true,
  breadcrumb,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  note?: string;
  visual?: ReactNode;
  showCtas?: boolean;
  breadcrumb?: ReactNode;
}) {
  return (
    <section className="bg-white">
      <div className={cx(container, "pb-16 pt-10 sm:pb-24 sm:pt-16")}>
        {breadcrumb}
        <div className={cx("grid items-center gap-12", visual ? "lg:grid-cols-[1.05fr_1fr]" : "")}>
          <div className={visual ? "" : "max-w-3xl"}>
            <p className="text-sm font-semibold text-accent-700">{eyebrow}</p>
            <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-navy-900 sm:text-5xl lg:text-[3.5rem] lg:leading-[1.05]">{title}</h1>
            <p className="mt-5 max-w-2xl text-pretty text-lg text-graphite-700 sm:text-xl">{lead}</p>
            {showCtas ? <PrimaryCtas className="mt-8" /> : null}
            {note ? (
              <p className="mt-5 flex max-w-xl items-start gap-2 text-sm text-graphite-700">
                <Icon name="info" size="sm" className="mt-0.5 shrink-0 text-graphite-500" />
                <span>{note}</span>
              </p>
            ) : null}
          </div>
          {visual ? <div className="min-w-0">{visual}</div> : null}
        </div>
      </div>
    </section>
  );
}

/* ---------- Feature grid ---------- */

function IconTile({ name }: { name: IconName }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-white">
      <Icon name={name} />
    </span>
  );
}

export function FeatureGrid({ items, columns = 3, headingLevel = "h3" }: { items: FeatureItem[]; columns?: 2 | 3; headingLevel?: "h2" | "h3" }) {
  const H = headingLevel;
  return (
    <ul className={cx("grid gap-5", columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3")}>
      {items.map((it) => (
        <li key={it.title} className="flex flex-col rounded-xl border border-graphite-200 bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            {it.icon ? <IconTile name={it.icon} /> : <span />}
            {it.status ? <StatusChip status={it.status} /> : null}
          </div>
          <H className="mt-4 text-lg font-semibold text-navy-900">{it.title}</H>
          <p className="mt-2 text-base text-graphite-700">{it.body}</p>
          {it.href && it.linkLabel ? (
            <Link href={it.href} className={cx(textLink, "mt-auto pt-3")}>
              {it.linkLabel}
              <Icon name="next" size="sm" />
            </Link>
          ) : null}
        </li>
      ))}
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
          <ul className="mt-6 divide-y divide-graphite-200 border-y border-graphite-200">
            {bullets.map((b) => (
              <li key={b.text} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <span className="flex min-w-0 flex-1 basis-56 items-start gap-2 text-base text-graphite-900">
                  {b.status === "planned" || b.status === "in_development" ? (
                    <span aria-hidden="true" className="mt-2 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <span className="h-1.5 w-1.5 rounded-full bg-graphite-400" />
                    </span>
                  ) : (
                    <Icon name="check" size="sm" className="mt-1 shrink-0 text-accent-700" />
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

export function Steps({ items }: { items: { title: string; body: string; status?: CapabilityStatus }[] }) {
  return (
    <ol className={cx("grid gap-5", items.length === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2 lg:grid-cols-3")}>
      {items.map((s, i) => (
        <li key={s.title} className="flex flex-col rounded-xl border border-graphite-200 bg-white p-6">
          <div className="flex items-center justify-between gap-3">
            <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full border border-navy-900 text-sm font-semibold text-navy-900">
              {i + 1}
            </span>
            {s.status ? <StatusChip status={s.status} /> : null}
          </div>
          <h3 className="mt-4 text-lg font-semibold text-navy-900">
            <span className="sr-only">Step {i + 1}: </span>
            {s.title}
          </h3>
          <p className="mt-2 text-base text-graphite-700">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/* ---------- Capability list ---------- */

export function CapabilityGroups({ groups }: { groups: CapabilityGroup[] }) {
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <div key={g.title} id={g.id} className="scroll-mt-24 overflow-hidden rounded-xl border border-graphite-200 bg-white">
          <div className="flex items-start gap-3 border-b border-graphite-200 px-5 py-4 sm:px-6">
            {g.icon ? <Icon name={g.icon} className="mt-1 shrink-0 text-accent-700" /> : null}
            <div>
              <h3 className="text-lg font-semibold text-navy-900">{g.title}</h3>
              {g.summary ? <p className="mt-0.5 text-sm text-graphite-700">{g.summary}</p> : null}
            </div>
          </div>
          <ul className="divide-y divide-graphite-200">
            {g.rows.map((r) => (
              <li key={r.name} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:px-6">
                <div className="min-w-0">
                  <p className="text-base font-medium text-graphite-900">{r.name}</p>
                  <p className="mt-0.5 text-sm text-graphite-700">{r.detail}</p>
                </div>
                <StatusChip status={r.status} className="self-start" />
              </li>
            ))}
          </ul>
        </div>
      ))}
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
      <div className="hidden overflow-hidden rounded-xl border border-graphite-200 bg-white sm:block">
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-graphite-200 bg-graphite-50 text-sm text-graphite-700">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="px-6 py-3 font-medium">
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
          <li key={r.label} className="rounded-xl border border-graphite-200 bg-white p-4">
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

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  return (
    <div className="max-w-3xl divide-y divide-graphite-200 border-y border-graphite-200">
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-medium text-navy-900 [&::-webkit-details-marker]:hidden">
            {f.q}
            <Icon name="expand" className="shrink-0 text-graphite-500 transition-transform group-open:rotate-180" />
          </summary>
          <p className="pb-5 pr-8 text-base text-graphite-700">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

/* ---------- Notice, code, CTA band ---------- */

export function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-xl border border-warning-700/30 bg-warning-50 p-5">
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
    <figure className="overflow-hidden rounded-xl border border-navy-800 bg-navy-950 shadow-lg">
      <figcaption className="border-b border-white/10 px-4 py-2.5 font-mono text-xs text-graphite-300">{label}</figcaption>
      <pre tabIndex={0} aria-label={label} className="on-dark overflow-x-auto p-4 font-mono text-xs leading-relaxed text-graphite-100 sm:text-sm">
        {code}
      </pre>
    </figure>
  );
}

export function CtaBand() {
  return (
    <section className="on-dark bg-navy-900 py-16 sm:py-24" aria-labelledby="cta-band-title">
      <div className={container}>
        <div className="max-w-3xl">
          <h2 id="cta-band-title" className="text-balance text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            {CTA_BAND.title}
          </h2>
          <p className="mt-4 text-lg text-graphite-300">{CTA_BAND.body}</p>
          <PrimaryCtas onDark className="mt-8" />
          <p className="mt-5 text-sm text-graphite-300">{CTA_BAND.note}</p>
        </div>
      </div>
    </section>
  );
}

export { textLink };
