import type { ReactNode } from "react";
import { Scene } from "@/components/art";
import { hueClass, type Hue, type SceneName } from "@/lib/page-look";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/**
 * Illustrated group: a coloured head with its own small scene, then the content. Use one hue per idea on a page.
 * `legend` renders a real <fieldset> named after the title (for groups of form fields).
 */
export function Panel({
  hue,
  scene,
  title,
  note,
  aside,
  children,
  legend = false,
  disabled,
  side = false,
  className,
}: {
  hue: Hue;
  scene?: SceneName;
  title: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  legend?: boolean;
  disabled?: boolean;
  /** Head on the left from lg (for short groups). */
  side?: boolean;
  className?: string;
}) {
  const body = (
    <div className={cx("overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2", side && "lg:grid lg:grid-cols-[13.5rem_1fr]")}>
      <div className={cx("relative flex items-center gap-4 overflow-hidden bg-hue-soft px-5 py-4 sm:px-6", side && "lg:flex-col lg:items-start lg:justify-between lg:py-6")}>
        <span aria-hidden="true" className="absolute -bottom-16 -right-8 h-36 w-36 rounded-full bg-hue opacity-25" />
        <div className="relative min-w-0 flex-1" aria-hidden={legend || undefined}>
          <h2 className="flex flex-wrap items-center gap-2 text-[1.375rem] font-bold leading-7 tracking-[-0.025em] text-navy-900">{title}</h2>
          {note && <p className="mt-1 text-sm leading-5 text-graphite-700">{note}</p>}
        </div>
        {aside && <div className="relative shrink-0">{aside}</div>}
        {scene && <Scene name={scene} className={cx("relative h-16 shrink-0 sm:h-20", side && "lg:h-28 lg:self-end", !!aside && "hidden sm:block")} />}
      </div>
      {children !== undefined && <div className="min-w-0 px-5 py-5 sm:px-6">{children}</div>}
    </div>
  );
  return legend ? (
    <fieldset disabled={disabled} className={cx(hueClass[hue], "min-w-0", className)}>
      <legend className="sr-only">{title}</legend>
      {body}
    </fieldset>
  ) : (
    <section className={cx(hueClass[hue], "min-w-0", className)}>{body}</section>
  );
}

/** A choice that fills with its hue when picked. Wrap a checkbox or radio in it. */
export const pickClass =
  "group/pick relative cursor-pointer rounded-[var(--radius-card)] bg-graphite-50 ring-1 ring-inset ring-graphite-300 transition-[transform,background-color,box-shadow] duration-200 ease-spring hover:-translate-y-0.5 active:scale-[0.98] has-[:checked]:bg-hue-soft has-[:checked]:ring-[3px] has-[:checked]:ring-hue-ink has-[:disabled]:cursor-not-allowed has-[:disabled]:hover:translate-y-0 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-accent-600";

/** Tick that pops into the corner of a picked choice (decorative; the input carries the state). */
export function PickTick() {
  return (
    <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 z-10 flex h-7 w-7 scale-0 items-center justify-center rounded-full bg-hue-ink text-white transition-transform duration-300 ease-spring group-has-[:checked]/pick:scale-100">
      <svg viewBox="0 0 16 16" className="h-4 w-4">
        <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
