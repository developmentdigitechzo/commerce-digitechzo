import type { StatusMeta, Tone } from "@/lib/status";
import { cx } from "./ui";
import { StatusGlyph } from "./icons";

const toneClass: Record<Tone, string> = {
  neutral: "bg-graphite-100 text-graphite-700 border-graphite-200",
  info: "bg-info-50 text-info-700 border-info-700/15",
  progress: "bg-info-50 text-info-700 border-info-700/15",
  success: "bg-success-50 text-success-700 border-success-700/15",
  warning: "bg-warning-50 text-warning-700 border-warning-700/20",
  danger: "bg-danger-50 text-danger-700 border-danger-700/15",
};

/** Status badge: text + icon shape + colour (never colour alone). */
export function StatusBadge({ meta, className }: { meta: StatusMeta; className?: string }) {
  return (
    <span
      title={meta.hint}
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border py-0.5 pl-1.5 pr-2.5 text-xs font-medium leading-5",
        toneClass[meta.tone],
        className,
      )}
    >
      <StatusGlyph icon={meta.icon} />
      {meta.label}
    </span>
  );
}
