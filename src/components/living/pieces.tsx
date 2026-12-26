import Link from "@/components/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { hueClass, type Hue, type SceneName } from "@/lib/page-look";
import s from "./living.module.css";

/** Big friendly block heading with one optional line and a right-hand slot. */
export function BlockTitle({ title, hint, end, className }: { title: ReactNode; hint?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <div className={cx("mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1", className)}>
      <div className="min-w-0">
        <h2 className="text-xl font-bold leading-7 tracking-[-0.025em] text-navy-900">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-graphite-600">{hint}</p>}
      </div>
      {end}
    </div>
  );
}

/** Coloured panel: soft hue surface with a large round shape in the corner. */
export function HuePanel({ hue, children, className, as = "section", ...rest }: { hue: Hue; children: ReactNode; className?: string; as?: "section" | "div" | "article" } & { "data-testid"?: string }) {
  const Tag = as;
  return (
    <Tag className={cx(hueClass[hue], "relative overflow-hidden rounded-[var(--radius-card)] bg-hue-soft p-4 sm:p-5", className)} {...rest}>
      <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-hue opacity-15" />
      <div className="relative">{children}</div>
    </Tag>
  );
}

export interface Shortcut {
  href: string;
  label: string;
  hue: Hue;
  scene: SceneName;
}

/** Category-style shortcuts: a picture tile with its name below, four across on a phone. Real destinations only. */
export function Shortcuts({ items, label }: { items: Shortcut[]; label: string }) {
  return (
    <nav aria-label={label}>
      <ul className="stagger grid grid-cols-4 gap-x-2.5 gap-y-4 lg:grid-cols-8 lg:gap-x-4">
        {items.map((i) => (
          <li key={i.href} className={hueClass[i.hue]}>
            <Link href={i.href} className="group flex flex-col items-center gap-2 rounded-2xl text-center">
              <span className="relative flex aspect-square w-full items-end justify-center overflow-hidden rounded-[1.375rem] bg-hue-soft transition-transform duration-300 ease-spring group-hover:-translate-y-1 group-active:scale-90">
                <span aria-hidden="true" className="absolute -bottom-1/3 left-1/2 h-3/4 w-[130%] -translate-x-1/2 rounded-[50%] bg-hue opacity-25 transition-transform duration-500 ease-spring group-hover:scale-125" />
                <Scene name={i.scene} className="relative w-[112%] max-w-none shrink-0 pb-1.5 transition-transform duration-300 ease-spring group-hover:scale-110" />
              </span>
              <span className="text-xs font-semibold leading-4 text-navy-900 sm:text-[0.8125rem]">{i.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export interface TodoItem {
  key: string;
  hue: Hue;
  icon: IconName;
  /** Real count. Left out for one-off jobs such as "finish setup". */
  count?: number;
  title: string;
  hint: string;
  href: string;
  cta: string;
}

/** Job tickets: swipe sideways on phones, wrap on desktop. */
export function TodoTickets({ items }: { items: TodoItem[] }) {
  return (
    <ul className={cx("stagger -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0", items.length !== 2 && items.length !== 4 && "lg:grid-cols-3")}>
      {items.map((t) => (
        <li key={t.key} className={cx(hueClass[t.hue], "shrink-0 snap-center sm:w-auto", items.length === 1 ? "w-full" : "w-[78%]")}>
          <Link href={t.href} className="group block h-full rounded-2xl transition-transform duration-300 ease-spring hover:-translate-y-1 active:scale-95">
            <span className={cx(s.ticket, "flex h-full min-h-24 items-stretch rounded-2xl bg-hue-soft")}>
            <span className="flex w-[5.25rem] shrink-0 items-center justify-center border-r-2 border-dashed border-hue px-2 text-hue-ink">
              {t.count === undefined ? (
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white transition-transform duration-300 ease-spring group-hover:rotate-6">
                  <Icon name={t.icon} size="lg" />
                </span>
              ) : (
                <span className="tabular text-[2.25rem] font-bold leading-none tracking-[-0.04em]">{t.count}</span>
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col justify-center py-3 pl-3.5 pr-4">
              <span className="text-[0.9375rem] font-bold leading-5 text-navy-900">{t.title}</span>
              <span className="mt-0.5 text-[0.8125rem] leading-5 text-graphite-700">{t.hint}</span>
              <span className="mt-1.5 inline-flex items-center gap-1 text-[0.8125rem] font-semibold text-hue-ink">
                {t.cta} <Icon name="next" size="sm" className="transition-transform duration-200 group-hover:translate-x-1" />
              </span>
            </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Horizontal ranking bars. Widths are the share of the largest real value; every bar carries its number as text. */
export function RankBars({ rows, testId }: { rows: { key: string; label: ReactNode; value: number; text: ReactNode; hue?: Hue }[]; testId?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="flex flex-col gap-3" data-testid={testId}>
      {rows.map((r, i) => (
        <li key={r.key} className={r.hue && hueClass[r.hue]}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold text-navy-900">{r.label}</span>
            <span className="tabular shrink-0 font-bold text-navy-900">{r.text}</span>
          </div>
          <div aria-hidden="true" className="h-3.5 overflow-hidden rounded-full bg-graphite-100">
            <div className={cx("h-full rounded-full bg-hue", s.growX)} style={{ width: `${r.value > 0 ? Math.max(3, (r.value / max) * 100) : 0}%`, animationDelay: `${i * 70}ms` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

const FACE_HUES: Hue[] = ["violet", "coral", "teal", "marigold", "pink", "sky", "green"];
const hash = (v: string) => [...v].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A little face made from the name, the same every time. Decorative (the name is always written next to it). */
export function Face({ seed, className, asleep = false }: { seed: string; className?: string; asleep?: boolean }) {
  const h = hash(seed);
  const hair = h % 4;
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className={cx("art shrink-0 rounded-2xl", hueClass[FACE_HUES[h % FACE_HUES.length]!], className)}>
      <rect width="48" height="48" fill="var(--h-soft)" />
      <path d="M6 52a18 16 0 0 1 36 0z" fill="var(--h)" />
      <circle cx="24" cy="24" r="12" fill={["#f3c9a4", "#c98d62", "#8f5a3c", "#e0ac80"][(h >>> 3) % 4]} />
      {hair === 0 && <path d="M12 23a12 12 0 0 1 24 0c-3-5-7-6-12-6s-9 1-12 6z" fill="#0b1b33" />}
      {hair === 1 && <path d="M11 30V22a13 13 0 0 1 26 0v8h-4V20q-9 1-13-4-1 6-5 6v8z" fill="#0b1b33" />}
      {hair === 2 && <path d="M12 21a12 12 0 0 1 24-1q-8 1-13-4-4 4-11 5zM30 8a4 4 0 1 1 0 .1z" fill="#3b2314" />}
      {hair === 3 && <path d="M13 19q-1-9 11-9t11 9q-4-4-11-4t-11 4z" fill="#3b2314" />}
      {asleep ? (
        <path d="M17 26q2 1.6 4 0M27 26q2 1.6 4 0" fill="none" stroke="#0b1b33" strokeWidth="1.8" strokeLinecap="round" />
      ) : (
        <>
          <circle cx="19.5" cy="25" r="1.7" fill="#0b1b33" className="animate-blink" />
          <circle cx="28.5" cy="25" r="1.7" fill="#0b1b33" className="animate-blink" />
        </>
      )}
      <path d="M21 30q3 2.6 6 0" fill="none" stroke="#0b1b33" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
