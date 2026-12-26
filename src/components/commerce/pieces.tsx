/* eslint-disable @next/next/no-img-element -- stored renditions are already sized; the image optimizer is not used */
import Link from "@/components/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { buttonClass, cx } from "@/components/ui";
import { hueFor, seedOf } from "./look";
import css from "./commerce.module.css";

/*
 * Pieces shared by the selling screens (products, orders, counter, customers, discounts, delivery).
 * Server-compatible, no state. Colours come from the hue of the parent.
 */

/* ------------------------------------------------------------------ Pictures */

const BLOBS = [
  <circle key="a" cx="122" cy="34" r="46" fill="var(--h)" opacity="0.35" />,
  <path key="b" d="M0 160V96a80 80 0 0 1 80 64z" fill="var(--h)" opacity="0.4" />,
  <path key="c" d="M160 0v70A70 70 0 0 1 90 0z" fill="var(--h)" opacity="0.45" />,
  <path key="d" d="M0 118q40-34 80 0t80 0v42H0z" fill="var(--h)" opacity="0.38" />,
];
const MARKS = [
  <circle key="a" cx="30" cy="32" r="8" fill="var(--h-ink)" />,
  <path key="b" d="m30 20 4 9 9 4-9 4-4 9-4-9-9-4 9-4z" fill="var(--h-ink)" />,
  <rect key="c" x="20" y="22" width="18" height="18" rx="5" fill="var(--h-ink)" transform="rotate(18 29 31)" />,
];

/** The real photo when there is one, otherwise a colour tile with the first letter (clearly a placeholder, never a fake photo). */
export function ProductPicture({ name, src, className, eager }: { name: string; src?: string | null; className?: string; eager?: boolean }) {
  if (src) return <img src={src} alt="" loading={eager ? "eager" : "lazy"} className={cx("bg-graphite-100 object-cover", className)} />;
  const s = seedOf(name);
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 160 160" preserveAspectRatio="xMidYMid slice" className={cx(hueFor(name), "bg-hue-soft", className)}>
      {BLOBS[s % BLOBS.length]}
      {MARKS[(s >> 3) % MARKS.length]}
      <path d="M52 62h56l7 54a7 7 0 0 1-7 8H52a7 7 0 0 1-7-8z" fill="#fff" />
      <path d="M66 70V56a14 14 0 0 1 28 0v14" fill="none" stroke="var(--h-ink)" strokeWidth="5" strokeLinecap="round" />
      <text x="80" y="110" textAnchor="middle" fontSize="34" fontWeight="800" fill="var(--h-ink)" fontFamily="inherit">
        {([...name.trim()][0] ?? "?").toUpperCase()}
      </text>
    </svg>
  );
}

/** Friendly face for a person. Shape and colour come from the name only; it says nothing about them. */
export function Face({ name, className }: { name: string; className?: string }) {
  const s = seedOf(name);
  const hat = (s >> 2) % 4;
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 64 64" className={cx(hueFor(name), "shrink-0 rounded-full bg-hue-soft", className)}>
      <path d="M8 64a24 20 0 0 1 48 0z" fill="var(--h)" />
      <circle cx="32" cy="30" r="17" fill="#fff" />
      {hat === 0 && <path d="M15 28a17 17 0 0 1 34 0z" fill="var(--h-ink)" />}
      {hat === 1 && <path d="M16 25q16-22 32 0-16-7-32 0z" fill="var(--h-ink)" />}
      {hat === 2 && <circle cx="32" cy="11" r="6" fill="var(--h-ink)" />}
      {hat === 3 && <path d="M15 32a17 17 0 0 1 34 0" fill="none" stroke="var(--h-ink)" strokeWidth="5" />}
      <circle cx="26" cy="33" r="2.4" fill="#0b1b33" />
      <circle cx="38" cy="33" r="2.4" fill="#0b1b33" />
      {(s >> 5) % 2 === 0 ? (
        <path d="M27 39q5 4 10 0" fill="none" stroke="#0b1b33" strokeWidth="2.4" strokeLinecap="round" />
      ) : (
        <path d="M27 38h10a5 5 0 0 1-10 0z" fill="#0b1b33" />
      )}
    </svg>
  );
}

/** Up to ten boxes on a shelf, one per unit; a plus sign when there are more. The exact number is always written next to it. */
export function Shelf({ units, className }: { units: number; className?: string }) {
  const n = Math.max(0, Math.min(10, units));
  return (
    <span aria-hidden="true" className={cx("inline-flex flex-col gap-1", className)}>
      <span className="flex h-5 items-end gap-1">
        {Array.from({ length: 10 }, (_, i) => (
          <span
            key={i}
            style={{ animationDelay: `${i * 35}ms` }}
            className={cx("h-4 w-3 rounded-[4px]", i < n ? "origin-bottom animate-grow bg-hue" : "border border-dashed border-graphite-300")}
          />
        ))}
        {units > 10 && <span className="pl-0.5 text-xs font-bold leading-4 text-hue-ink">+</span>}
      </span>
      <span className="h-1 rounded-full bg-hue-ink/70" />
    </span>
  );
}

/** Five stars, filled to the rating. The text alternative is given by the caller. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cx("inline-flex gap-0.5", className)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} viewBox="0 0 24 24" style={{ animationDelay: `${i * 70}ms` }} className={cx("h-5 w-5", i <= rating ? "animate-pop fill-[#ffb52e]" : "fill-graphite-200")}>
          <path d="M12 2l3 6.6 7.1.8-5.3 4.8 1.5 7-6.3-3.6-6.3 3.6 1.5-7L1.9 9.4 9 8.6z" />
        </svg>
      ))}
    </span>
  );
}

export function Confetti() {
  const c = ["#ff6a4d", "#ffb52e", "#8a6bff", "#1fb378", "#ff5f9e", "#3d9bff"];
  return (
    <span aria-hidden="true" className={cx(css.confetti, "pointer-events-none absolute inset-0 overflow-hidden")}>
      {Array.from({ length: 16 }, (_, i) => (
        <i key={i} style={{ left: `${4 + i * 6}%`, top: `${(i * 13) % 30}%`, background: c[i % c.length], animationDelay: `${(i * 90) % 500}ms` }} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ Surfaces */

/** White panel with a coloured icon tile: the standard block of these screens. */
export function Panel({
  title,
  icon,
  hue,
  aside,
  children,
  className,
  id,
  flush,
}: {
  title: ReactNode;
  icon: IconName;
  hue?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  /** No inner padding (lists that run edge to edge). */
  flush?: boolean;
}) {
  return (
    <section id={id} className={cx(hue, "scroll-mt-24 overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pb-1 pt-4 sm:px-5">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[1.0625rem] font-bold tracking-[-0.015em] text-navy-900">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hue-soft text-hue-ink">
            <Icon name={icon} />
          </span>
          {title}
        </h2>
        {aside && <div className="text-[0.8125rem] font-medium text-graphite-700">{aside}</div>}
      </div>
      <div className={flush ? "pt-2" : "px-4 pb-5 pt-3 sm:px-5"}>{children}</div>
    </section>
  );
}

/** Tap to open. Native details, 44px summary, soft hue background when open. */
export function Fold({ summary, icon = "add", children, open, className, danger }: { summary: ReactNode; icon?: IconName; children: ReactNode; open?: boolean; className?: string; danger?: boolean }) {
  return (
    <details open={open} className={cx("group/fold rounded-2xl bg-graphite-50 transition-colors duration-200 open:bg-hue-soft/50", className)}>
      <summary
        className={cx(
          "flex min-h-12 cursor-pointer list-none items-center gap-2.5 rounded-2xl px-3.5 text-sm font-semibold transition-transform duration-200 ease-spring active:scale-[0.98] [&::-webkit-details-marker]:hidden",
          danger ? "text-danger-700" : "text-navy-900",
        )}
      >
        <Icon name={icon} size="sm" className={danger ? "text-danger-700" : "text-hue-ink"} />
        <span className="min-w-0 flex-1">{summary}</span>
        <Icon name="expand" size="sm" className="text-graphite-600 transition-transform duration-300 ease-spring group-open/fold:rotate-180" />
      </summary>
      <div className="px-3.5 pb-4 pt-1">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------------ Finding things */

export interface ChipItem {
  href: string;
  label: string;
  active?: boolean;
  icon?: IconName;
  testId?: string;
}

/** One row of filter chips. Swipes sideways on phones. */
export function ChipRow({ label, items, className, testId }: { label: string; items: ChipItem[]; className?: string; testId?: string }) {
  return (
    <nav aria-label={label} data-testid={testId} className={cx("-mx-4 flex gap-2 overflow-x-auto px-4 py-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0", className)}>
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          aria-current={c.active ? "true" : undefined}
          data-testid={c.testId}
          className={cx(
            "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-[background-color,color,transform] duration-200 ease-spring active:scale-95",
            c.icon ? "pl-1.5 pr-4" : "px-4",
            c.active ? "bg-navy-900 text-white shadow-e2" : "border border-graphite-200 bg-white text-graphite-700 hover:-translate-y-0.5 hover:border-graphite-300",
          )}
        >
          {c.icon && (
            <span className={cx("flex h-8 w-8 items-center justify-center rounded-full", c.active ? "bg-white/15 text-white" : "bg-hue-soft text-hue-ink")}>
              <Icon name={c.icon} size="sm" />
            </span>
          )}
          {c.label}
        </Link>
      ))}
    </nav>
  );
}

/** The checkout set-up pages, as one swipeable row. */
export function SetupTabs({ storeId, current }: { storeId: string; current: "shipping" | "discounts" }) {
  const item = (key: string, label: string, icon: IconName): ChipItem => ({ href: `/app/stores/${storeId}/${key}`, label, icon, active: key === current });
  return (
    <ChipRow
      label="Checkout set-up"
      testId="commerce-tabs"
      className="mb-6"
      items={[item("settings", "Payments and basics", "billing"), item("shipping", "Delivery", "shipping"), item("tax", "Tax, invoices, returns", "page"), item("discounts", "Discount codes", "discounts")]}
    />
  );
}

/** On or off, in words and with a dot. */
export function OnPill({ on, children }: { on: boolean; children?: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", on ? "bg-success-50 text-success-700" : "bg-graphite-100 text-graphite-700")}>
      <span aria-hidden="true" className={cx("h-2 w-2 rounded-full", on ? "bg-success-700" : "border border-graphite-500")} />
      {children ?? (on ? "On" : "Off")}
    </span>
  );
}

/** Big rounded search field with its icon. The visible placeholder is not the label: pass one. */
export function SearchField({ id, label, defaultValue, placeholder, testId }: { id: string; label: string; defaultValue: string; placeholder: string; testId?: string }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-hue-ink" />
      <input
        id={id}
        name="q"
        type="search"
        aria-label={label}
        data-testid={testId}
        defaultValue={defaultValue}
        maxLength={100}
        placeholder={placeholder}
        className="min-h-12 w-full rounded-full border border-graphite-400 bg-white pl-11 pr-4 text-base text-graphite-900 shadow-e1 transition-[border-color,box-shadow] duration-150 placeholder:text-graphite-500 hover:border-graphite-500 focus:border-accent-600 focus:outline-none focus:ring-4 focus:ring-accent-600/20 md:text-sm"
      />
    </div>
  );
}

/** Pictures or a dense table (from md up; phones always get the pictures). */
export function ViewSwitch({ table, cardsHref, tableHref }: { table: boolean; cardsHref: string; tableHref: string }) {
  const item = (href: string, on: boolean, label: string, icon: IconName) => (
    <Link
      href={href}
      aria-current={on ? "true" : undefined}
      className={cx("inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors duration-150", on ? "bg-white text-navy-900 shadow-e1" : "text-graphite-700 hover:text-navy-900")}
    >
      <Icon name={icon} size="sm" />
      {label}
    </Link>
  );
  return (
    <nav aria-label="View" className="hidden shrink-0 rounded-full bg-graphite-150 p-1 md:inline-flex">
      {item(cardsHref, !table, "Cards", "overview")}
      {item(tableHref, table, "Table", "checklist")}
    </nav>
  );
}

export function Pager({ children, prev, next, testId }: { children: ReactNode; prev?: string | null; next?: string | null; testId?: string }) {
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-sm text-graphite-700">
      <span data-testid={testId}>{children}</span>
      <span className="flex gap-2">
        {prev && <Link href={prev} className={buttonClass("secondary", "rounded-full", "sm")}>Previous</Link>}
        {next && <Link href={next} className={buttonClass("secondary", "rounded-full", "sm")}>Next</Link>}
      </span>
    </div>
  );
}

export { css as commerceCss };
