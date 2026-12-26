import { Icon, type IconName } from "@/components/icons";
import { cx } from "@/components/ui";
import { PICKUP_STATUS_TEXT } from "@/lib/pickup-words";
import css from "./commerce.module.css";

export interface Stop {
  key: string;
  label: string;
  icon: IconName;
}

export const ORDER_STOPS: Stop[] = [
  { key: "placed", label: "Placed", icon: "orders" },
  { key: "confirmed", label: "Confirmed", icon: "check" },
  { key: "packed", label: "Packed", icon: "products" },
  { key: "shipped", label: "Shipped", icon: "shipping" },
  { key: "delivered", label: "Delivered", icon: "home" },
];

const PICKUP_STOPS: Stop[] = ORDER_STOPS.map((s) => ({ ...s, label: PICKUP_STATUS_TEXT[s.key] ?? s.label, icon: s.key === "shipped" ? "stores" : s.key === "delivered" ? "check" : s.icon }));

/**
 * A road with stops. It only draws the saved status: `current` is looked up in `stops`, and a status that is not
 * on the road (cancelled, rejected) shows an empty road with the reason next to it, because the last stop reached is not known.
 * The movement plays once. The large size is made for a dark (navy) stage.
 */
export function Journey({ stops, current, size = "sm", label }: { stops: Stop[]; current: string; size?: "sm" | "lg"; label: string }) {
  const at = stops.findIndex((s) => s.key === current);
  const last = stops.length - 1;
  const lg = size === "lg";
  const inset = `${50 / stops.length}%`;
  return (
    <ol aria-label={label} className="relative flex w-full">
      <li aria-hidden="true" className={cx("absolute h-1.5 -translate-y-1/2 overflow-hidden rounded-full", lg ? "top-6 bg-white/20" : "top-4 bg-graphite-150")} style={{ left: inset, right: inset }}>
        {at > 0 && <span className={cx(css.fill, "block h-full rounded-full bg-hue")} style={{ width: `${(at / last) * 100}%` }} />}
      </li>
      {stops.map((s, i) => {
        const state = at < 0 ? "none" : i < at ? "done" : i === at ? "now" : "next";
        return (
          <li key={s.key} aria-current={state === "now" ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
            <span className={cx("flex items-center justify-center", lg ? "h-12" : "h-8")}>
              <span
                className={cx(
                  "flex items-center justify-center rounded-full",
                  state === "now" && cx(css.arrive, "shadow-e2", lg ? "h-12 w-12 bg-white text-navy-900" : "h-8 w-8 bg-navy-900 text-white"),
                  state === "done" && cx("bg-hue text-navy-900", lg ? "h-8 w-8" : "h-5 w-5"),
                  (state === "next" || state === "none") && cx("border-2 border-dashed", lg ? "h-8 w-8 border-white/50 bg-navy-900 text-white/80" : "h-4 w-4 border-graphite-300 bg-white"),
                )}
              >
                {state === "done" ? <Icon name="check" size="sm" className={lg ? "" : "h-3 w-3"} /> : (state === "now" || lg) && <Icon name={s.icon} size={state === "now" && lg ? "lg" : "sm"} />}
              </span>
            </span>
            <span className={cx(lg ? "text-[0.6875rem] sm:text-[0.8125rem]" : "text-[0.6875rem]", state === "now" ? cx("font-bold", lg ? "text-white" : "text-navy-900") : cx("font-medium", lg ? "text-white/80" : "text-graphite-600"), !lg && state !== "now" && "sr-only")}>
              {s.label}
              {state === "done" && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The road of one order. A counter sale has no road: it was handed over at the counter. */
export function OrderRoad({ status, source, pickup = false, size = "sm" }: { status: string; source: string; pickup?: boolean; size?: "sm" | "lg" }) {
  if (status === "cancelled") {
    return (
      <span className={cx("flex items-center justify-center gap-2 font-semibold", size === "lg" ? "min-h-20 text-xl text-white" : "min-h-[3.375rem] text-sm text-graphite-700")}>
        <span className={cx(css.stamp, "inline-flex -rotate-3 items-center gap-1.5 rounded-lg border-2 border-current px-3 py-1")}>Cancelled</span>
      </span>
    );
  }
  if (source === "counter" && status === "delivered") {
    return (
      <span className={cx("flex items-center justify-center gap-2 font-semibold", size === "lg" ? "min-h-20 text-lg text-white" : "min-h-[3.375rem] text-sm text-navy-900")}>
        <span className={cx(css.arrive, "flex h-9 w-9 items-center justify-center rounded-full", size === "lg" ? "bg-hue text-navy-950" : "bg-navy-900 text-white")}><Icon name="stores" /></span>
        Handed over at the counter
      </span>
    );
  }
  return <Journey stops={pickup ? PICKUP_STOPS : ORDER_STOPS} current={status} size={size} label="Order progress" />;
}
