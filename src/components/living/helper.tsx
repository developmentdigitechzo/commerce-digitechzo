import { cx } from "@/components/ui";
import s from "./living.module.css";

export type HelperMood = "idle" | "thinking" | "listening" | "happy" | "sorry";

const NAVY = "var(--color-navy-900)";

/** The assistant's face. Its expression follows the real chat state (working, listening, done, did not work). Decorative. */
export function Helper({ mood = "idle", className }: { mood?: HelperMood; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 120 120" className={cx("art shrink-0", className)}>
      {mood === "listening" && (
        <g stroke="#ff6a4d" strokeWidth="4" fill="none">
          <circle cx="60" cy="58" r="50" className={s.wave} />
          <circle cx="60" cy="58" r="50" className={cx(s.wave, "[animation-delay:450ms]")} />
        </g>
      )}
      <g className="animate-bob">
        <path d="M60 24V14" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />
        <circle cx="60" cy="11" r="6" fill="#ffb52e" className={mood === "thinking" ? "animate-pulse" : "animate-twinkle"} />
        <rect x="13" y="46" width="12" height="24" rx="6" fill="#0f8277" />
        <rect x="95" y="46" width="12" height="24" rx="6" fill="#0f8277" />
        <path d="M34 112a26 22 0 0 1 52 0z" fill="#14b8a6" />
        <path d="M48 96h24v16H48z" fill="#fff" />
        <path d="M54 96v16M66 96v16" stroke="#ff6a4d" strokeWidth="5" />
        <rect x="20" y="24" width="80" height="68" rx="28" fill={NAVY} />
        <rect x="29" y="36" width="62" height="44" rx="19" fill="#eefaf8" />
        {mood === "happy" ? (
          <path d="M40 56q6-8 12 0M68 56q6-8 12 0" fill="none" stroke={NAVY} strokeWidth="4.5" strokeLinecap="round" />
        ) : (
          <g className={mood === "thinking" ? s.think : undefined}>
            <circle cx="46" cy="55" r="5.5" fill={NAVY} className="animate-blink" />
            <circle cx="74" cy="55" r="5.5" fill={NAVY} className="animate-blink" />
          </g>
        )}
        {mood === "sorry" ? (
          <path d="M53 71q7-5 14 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />
        ) : mood === "listening" ? (
          <ellipse cx="60" cy="69" rx="5" ry="4" fill={NAVY} />
        ) : (
          <path d="M52 67q8 7 16 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />
        )}
        <circle cx="37" cy="66" r="4" fill="#ff5f9e" opacity="0.45" />
        <circle cx="83" cy="66" r="4" fill="#ff5f9e" opacity="0.45" />
      </g>
    </svg>
  );
}
