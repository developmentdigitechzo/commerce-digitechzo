import type { StatusIcon, StatusMeta, Tone } from "@/lib/status";
import { cx } from "./ui";

const toneClass: Record<Tone, string> = {
  neutral: "bg-graphite-100 text-graphite-700 border-graphite-200",
  info: "bg-info-50 text-info-700 border-info-700/20",
  progress: "bg-info-50 text-info-700 border-info-700/20",
  success: "bg-success-50 text-success-700 border-success-700/20",
  warning: "bg-warning-50 text-warning-700 border-warning-700/25",
  danger: "bg-danger-50 text-danger-700 border-danger-700/20",
};

function Icon({ icon }: { icon: StatusIcon }) {
  const common = { "aria-hidden": true, viewBox: "0 0 16 16", className: "h-3.5 w-3.5 shrink-0" } as const;
  switch (icon) {
    case "check":
      return (
        <svg {...common}>
          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <path d="M8 2l6.5 12h-13L8 2z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M8 6.5v3.5M8 12v.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "x":
      return (
        <svg {...common}>
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "pause":
      return (
        <svg {...common}>
          <path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "spinner":
      return (
        <svg {...common} className="h-3.5 w-3.5 shrink-0 animate-spin">
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
          <path d="M14 8a6 6 0 00-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "unplug":
      return (
        <svg {...common}>
          <path d="M3 13l3-3M13 3l-3 3M6.5 6.5l3 3M5 8l3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "dot":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="3" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
  }
}

/** Status pill: text + icon shape + colour (never colour alone). */
export function StatusBadge({ meta, className }: { meta: StatusMeta; className?: string }) {
  return (
    <span
      title={meta.hint}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
        toneClass[meta.tone],
        className,
      )}
    >
      <Icon icon={meta.icon} />
      {meta.label}
    </span>
  );
}
