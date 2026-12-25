import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { hueClass, type Hue } from "@/lib/page-look";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** Staff portal block: white card with a small hue tab. Denser and calmer than the merchant panels. */
export function Board({ hue, icon, title, note, aside, children, className }: { hue: Hue; icon: IconName; title: ReactNode; note?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx(hueClass[hue], "min-w-0 overflow-hidden rounded-[var(--radius-card)] bg-white shadow-e2", className)}>
      <div className="flex min-h-14 flex-wrap items-center gap-3 px-4 pt-3 sm:px-5">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hue text-navy-900">
          <Icon name={icon} size="sm" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.0625rem] font-bold leading-6 tracking-[-0.015em] text-navy-900">{title}</h2>
          {note && <p className="text-[0.8125rem] leading-[1.125rem] text-graphite-600">{note}</p>}
        </div>
        {aside}
      </div>
      <div className="px-4 pb-4 pt-3 sm:px-5">{children}</div>
    </section>
  );
}

/** Row of a definition list. */
export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-graphite-200 py-1.5 text-sm last:border-0">
      <dt className="text-graphite-700">{label}</dt>
      <dd className="text-right font-medium text-graphite-900 tabular">{children}</dd>
    </div>
  );
}

/** Quiet line for an empty block inside a page that has other content. */
export function Nothing({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border-2 border-dashed border-graphite-300 px-4 py-5 text-center text-sm text-graphite-700">{children}</p>;
}

/** Time line of recorded action names. */
export function ActionLog({ rows, testid }: { rows: { action: string; meta: string }[]; testid?: string }) {
  return (
    <ul className="relative grid gap-3 before:absolute before:bottom-3 before:left-[0.3125rem] before:top-3 before:border-l-2 before:border-dotted before:border-hue" data-testid={testid}>
      {rows.map((r, i) => (
        <li key={i} className={cx("relative flex flex-col gap-x-4 pl-7 before:absolute before:left-0 before:top-1.5 before:h-3 before:w-3 before:rounded-full before:ring-4 before:ring-white sm:flex-row sm:items-baseline sm:justify-between", i === 0 ? "before:bg-hue-ink" : "before:bg-hue")}>
          <span className="min-w-0 break-words font-mono text-[0.8125rem] text-graphite-900">{r.action}</span>
          <span className="shrink-0 text-xs text-graphite-600">{r.meta}</span>
        </li>
      ))}
    </ul>
  );
}

const STORE_TILE: Record<string, string> = { active: "bg-hue-ink", draft: "bg-hue-soft ring-2 ring-inset ring-hue", pending_connection: "hue-marigold bg-hue", paused: "bg-graphite-400", archived: "bg-graphite-200" };
/** One strip whose parts are the real store counts per status. */
export function StatusStrip({ parts }: { parts: { status: string; count: number }[] }) {
  return (
    <div aria-hidden="true" className="flex h-12 gap-1">
      {parts.filter((p) => p.count > 0).map((p) => (
        <span key={p.status} className={cx("min-w-3 origin-left animate-grow rounded-xl", STORE_TILE[p.status] ?? "bg-graphite-300")} style={{ flex: `${p.count} 0 0` }} />
      ))}
    </div>
  );
}
export const statusSwatch = (status: string) => STORE_TILE[status] ?? "bg-graphite-300";
