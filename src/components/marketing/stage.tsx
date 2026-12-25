import type { ReactNode } from "react";
import { Scene } from "@/components/art";
import css from "./marketing.module.css";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** The night-street backdrop shared by the home hero, the closing band and the sign-in pages. */
export function StageGlow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 bg-[radial-gradient(46rem_30rem_at_60%_70%,#12605f_0%,transparent_70%),radial-gradient(34rem_26rem_at_0%_100%,#4a2a7a_0%,transparent_70%),radial-gradient(34rem_26rem_at_100%_0%,#7a3a2a_0%,transparent_65%)] opacity-80"
    />
  );
}

/** Scalloped shop awning hanging from the edge above it. */
export function Awning({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx(css.awning, className)} />;
}

/** The little shop of the closing band: its shutter rolls up as it scrolls into view. */
export function OpeningShop({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 320 260" className={cx("art", className)}>
      <ellipse cx="160" cy="248" rx="130" ry="9" fill="#000" opacity="0.25" />
      <g className="animate-bob">
        <rect x="52" y="88" width="216" height="158" rx="22" fill="#fff" />
        <rect x="72" y="120" width="116" height="84" rx="16" fill="#0b1b33" />
        <circle cx="106" cy="156" r="13" fill="#fff" />
        <circle cx="109" cy="158" r="6.5" fill="#0b1b33" />
        <circle cx="154" cy="156" r="13" fill="#fff" />
        <circle cx="157" cy="158" r="6.5" fill="#0b1b33" />
        <path d="M118 180q12 9 24 0" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <g className={css.shutter}>
          <rect x="72" y="120" width="116" height="84" rx="12" fill="#ffb52e" />
          <path d="M74 138h112M74 156h112M74 174h112M74 192h112" stroke="#7d4e00" strokeOpacity="0.35" strokeWidth="3" />
        </g>
        <rect x="206" y="130" width="44" height="116" rx="10" fill="#0f8277" />
        <circle cx="241" cy="192" r="4.5" fill="#fff" />
        <path d="M62 34h196l26 56H36z" fill="#14b8a6" />
        <path d="M95 34h33l-9 56H78zM192 34h33l17 56h-41z" fill="#fff" />
        <path d="M36 88h42a21 21 0 0 1-42 0zM119 88h41a20.5 20.5 0 0 1-41 0zM201 88h41a20.5 20.5 0 0 1-41 0z" fill="#0f8277" />
        <path d="M78 88h41a20.5 20.5 0 0 1-41 0zM160 88h41a20.5 20.5 0 0 1-41 0zM242 88h42a21 21 0 0 1-42 0z" fill="#e3e6eb" />
      </g>
    </svg>
  );
}

const orbit = [
  { scene: "orders", hue: "hue-coral", at: "left-0 top-[4%]", delay: "" },
  { scene: "delivery", hue: "hue-sky", at: "right-0 top-0", delay: "[animation-delay:900ms]" },
  { scene: "money", hue: "hue-green", at: "right-[-2%] bottom-[14%]", delay: "[animation-delay:1700ms]" },
] as const;

/** Navy closing band: words on the left, the opening shop with three connected scenes on the right. */
export function StageBand({ titleId, children }: { titleId?: string; children: ReactNode }) {
  return (
    <section className="on-dark relative overflow-hidden bg-navy-950 text-white" aria-labelledby={titleId}>
      <StageGlow />
      <Awning className="hue-teal relative" />
      <div className="relative mx-auto grid w-full max-w-6xl items-center gap-10 px-5 py-14 sm:py-20 lg:grid-cols-[1.15fr_1fr]">
        <div>{children}</div>
        <div aria-hidden="true" className="relative mx-auto w-full max-w-md px-6 pt-6">
          <OpeningShop className="w-full" />
          {orbit.map((o) => (
            <span key={o.scene} className={cx(o.hue, o.at, o.delay, "absolute animate-float rounded-2xl bg-hue-soft p-1.5 shadow-e4 sm:p-2")}>
              <Scene name={o.scene} className="h-12 sm:h-16" />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
