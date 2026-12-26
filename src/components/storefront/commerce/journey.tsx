import { Icon, type IconName } from "@/components/icons";
import { PICKUP_STATUS_TEXT } from "@/lib/pickup-words";
import { VanMark } from "../scenes";

const STEPS: { key: string; label: string; icon: IconName }[] = [
  { key: "placed", label: "Placed", icon: "orders" },
  { key: "confirmed", label: "Confirmed", icon: "check" },
  { key: "packed", label: "Packed", icon: "products" },
  { key: "shipped", label: "Shipped", icon: "shipping" },
  { key: "delivered", label: "Delivered", icon: "home" },
];

/**
 * The order's road from shop to door. The van stops at the status the store has saved and nowhere else: it drives
 * there once when the page opens, then waits. A cancelled or unknown status shows no road at all.
 */
export function OrderJourney({ status, testId, pickup = false }: { status: string; testId: string; pickup?: boolean }) {
  const label = (s: (typeof STEPS)[number]) => (pickup ? PICKUP_STATUS_TEXT[s.key] : undefined) ?? s.label;
  const reached = STEPS.findIndex((s) => s.key === status);
  if (reached < 0) return null;
  const at = 10 + reached * 20;
  return (
    <div className="relative pt-14 sm:pt-16" style={{ "--at": `${at}%` } as React.CSSProperties}>
      <span aria-hidden="true" className="absolute top-0 left-[var(--at)] z-10 block w-14 sm:w-[4.5rem] -translate-x-1/2 transition-[left] duration-[1200ms] ease-standard starting:left-[10%]">
        <VanMark className="w-full" />
      </span>
      <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-[4.55rem] sm:top-[5.05rem] h-1 rounded-full bg-sf-border" />
      <span aria-hidden="true" className="absolute left-[10%] top-[4.55rem] sm:top-[5.05rem] h-1 w-[calc(var(--at)-10%)] rounded-full bg-sf-primary transition-[width] duration-[1200ms] ease-standard starting:w-0" />
      <ol className="relative grid grid-cols-5" aria-label="Order progress" data-testid={testId}>
        {STEPS.map((s, i) => {
          const done = i <= reached;
          return (
            <li key={s.key} className="flex flex-col items-center gap-1.5 text-center" aria-current={i === reached ? "step" : undefined}>
              <span
                aria-hidden="true"
                className={`inline-flex size-9 items-center justify-center rounded-full border-2 ${done ? "animate-pop border-sf-primary bg-sf-primary text-sf-on-primary" : "border-sf-border bg-sf-bg text-sf-muted"}`}
                style={done ? { animationDelay: `${i * 180}ms` } : undefined}
              >
                <Icon name={s.icon} size="sm" />
              </span>
              <span className={`text-[11px] leading-tight sm:text-sm ${i === reached ? "font-bold text-sf-text" : done ? "font-medium text-sf-text" : "text-sf-muted"}`}>
                {label(s)}
                <span className="sr-only">{done ? " (done)" : " (not yet)"}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
