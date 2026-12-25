import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import s from "./living.module.css";

type StepState = "complete" | "not_started" | "unavailable";
const word: Record<StepState, string> = { complete: "Complete", not_started: "Not started", unavailable: "Planned" };

const stepIcon: Record<string, IconName> = {
  profile: "stores",
  catalog: "products",
  payments: "billing",
  payments_online: "globe",
  shipping_tax: "shipping",
  policies: "docs",
  registered: "globe",
  key: "lock",
  first_event: "bolt",
};

function Stop({ state, icon, here, delay }: { state: StepState; icon: IconName; here: boolean; delay: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ animationDelay: `${delay}ms` }}
      className={cx(
        "relative z-10 flex h-12 w-12 shrink-0 animate-pop items-center justify-center rounded-full border-4 border-white",
        state === "complete" ? "bg-success-700 text-white" : here ? "bg-navy-900 text-white ring-4 ring-hue" : state === "unavailable" ? "bg-graphite-150 text-graphite-600" : "bg-white text-hue-ink ring-2 ring-hue",
      )}
    >
      <Icon name={state === "complete" ? "check" : icon} />
    </span>
  );
}

/** Setup as a short road: one stop per step. State is always written as text as well. */
export function JourneyStrip({ items }: { items: { key: string; title: string; state: StepState }[] }) {
  const next = items.findIndex((i) => i.state === "not_started");
  return (
    <ol className="-mx-4 flex overflow-x-auto px-4 pb-1 pt-1.5 scrollbar-none sm:mx-0 sm:px-0">
      {items.map((i, n) => (
        <li key={i.key} className="relative flex min-w-24 flex-1 flex-col items-center gap-1.5 px-1 text-center">
          {n < items.length - 1 && <span aria-hidden="true" className={cx("absolute left-1/2 top-[1.375rem] h-1 w-full", i.state === "complete" ? "bg-success-700" : cx(s.belt, "text-hue opacity-60"))} />}
          <Stop state={i.state} icon={stepIcon[i.key] ?? "check"} here={n === next} delay={n * 80} />
          <span className="text-xs font-semibold leading-4 text-navy-900">{i.title}</span>
          <span className={cx("text-xs", i.state === "complete" ? "font-medium text-success-700" : "text-graphite-700")}>{word[i.state]}</span>
        </li>
      ))}
    </ol>
  );
}

export interface JourneyStep {
  key: string;
  title: string;
  description: string;
  required: boolean;
  state: StepState;
  action?: ReactNode;
}

/** Setup as a road to opening day: a path down the page on phones, a two-lane route on desktop. */
export function JourneyRoad({ steps }: { steps: JourneyStep[] }) {
  const next = steps.findIndex((i) => i.state === "not_started");
  return (
    <ol className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
      {steps.map((step, n) => {
        const here = n === next;
        return (
          <li key={step.key} className="relative flex gap-3 pb-4" data-testid={`checklist-${step.key}`}>
            {n < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cx("absolute bottom-0 left-[1.375rem] top-6 w-1", n === steps.length - 2 && "md:hidden", step.state === "complete" ? "bg-success-700" : cx(s.beltDown, "text-hue opacity-60"))}
              />
            )}
            <Stop state={step.state} icon={stepIcon[step.key] ?? "check"} here={here} delay={n * 80} />
            <div
              className={cx(
                "min-w-0 flex-1 rounded-2xl px-4 py-3 transition-transform duration-300 ease-spring",
                here ? "bg-white shadow-e2 ring-2 ring-hue" : step.state === "unavailable" ? "bg-white/50" : "bg-white",
              )}
            >
              {here && <p className="mb-1 text-xs font-bold text-hue-ink">You are here</p>}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <h3 className="text-[0.9375rem] font-bold text-navy-900">
                  {step.title}
                  {step.required && <span className="ml-2 text-xs font-normal text-graphite-600">Required</span>}
                </h3>
                <span className={cx("text-xs font-semibold", step.state === "complete" ? "text-success-700" : step.state === "not_started" ? "text-warning-700" : "text-graphite-600")}>{word[step.state]}</span>
              </div>
              <p className="mt-0.5 text-[0.8125rem] leading-5 text-graphite-700">{step.description}</p>
              {step.action}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
