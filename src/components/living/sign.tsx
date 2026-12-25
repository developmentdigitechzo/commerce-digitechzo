import { cx } from "@/components/ui";
import { Awning } from "./shop";
import s from "./living.module.css";

/** Live preview of the shop being created: the sign shows what is typed. Closed, because a new store starts as a draft. */
export function ShopSign({ name, place, currency, className }: { name: string; place?: string; currency: string; className?: string }) {
  const shown = name.trim();
  return (
    <div className={cx("hue-coral group/shop overflow-hidden rounded-[1.75rem] bg-hue-soft px-5 pt-5 sm:px-8 sm:pt-7", className)} aria-hidden="true">
      <div className="mx-auto max-w-sm">
        <div className="relative mx-3 rounded-t-2xl border-2 border-b-0 border-navy-900 bg-navy-900 px-4 py-3 text-center">
          <span className="absolute left-3 top-1/2 h-2 w-2 -translate-y-1/2 animate-twinkle rounded-full bg-[#ffb52e]" />
          <span className="absolute right-3 top-1/2 h-2 w-2 -translate-y-1/2 animate-twinkle rounded-full bg-[#ffb52e] [animation-delay:400ms]" />
          <p className={cx("line-clamp-2 break-words px-3 text-xl font-bold leading-7 tracking-[-0.03em]", shown ? "text-white" : "text-white/70")}>{shown || "Your store name"}</p>
        </div>
        <Awning className="relative z-10" />
        <div className="mx-3 -mt-4 flex h-28 gap-3 border-2 border-b-0 border-navy-900 bg-white px-3 pt-7 sm:h-40">
          <div className="relative flex-1 overflow-hidden rounded-t-lg border-2 border-b-0 border-navy-900 bg-hue-soft">
            <svg viewBox="0 0 90 60" className="art absolute inset-x-0 bottom-0 mx-auto w-[80%]">
              <g className="animate-bob">
                <circle cx="31" cy="24" r="4" fill="#0b1b33" className="animate-blink" />
                <circle cx="59" cy="24" r="4" fill="#0b1b33" className="animate-blink" />
                <path d="M36 35q9 8 18 0" fill="none" stroke="#0b1b33" strokeWidth="3.5" strokeLinecap="round" />
              </g>
            </svg>
          </div>
          <div className={cx(s.shutter, "w-[30%] rounded-t-lg border-2 border-b-0 border-navy-900 bg-[repeating-linear-gradient(180deg,var(--h)_0_10px,var(--h-soft)_10px_13px)]")} />
        </div>
      </div>
      <div className="-mx-8 flex flex-wrap items-center justify-center gap-2 border-t-2 border-navy-900 bg-white px-8 py-3 text-xs font-semibold text-graphite-700">
        <span className="rounded-full bg-graphite-100 px-3 py-1">Starts as a draft</span>
        {place && <span className="rounded-full bg-hue-soft px-3 py-1 text-hue-ink">{place}</span>}
        <span className="tabular rounded-full bg-hue-soft px-3 py-1 text-hue-ink">{currency}</span>
      </div>
    </div>
  );
}
