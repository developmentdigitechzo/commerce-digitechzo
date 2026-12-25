import type { ReactNode } from "react";
import { ShopBuddy } from "@/components/art";
import { StageGlow } from "@/components/marketing/stage";
import { Logo } from "@/components/ui";

/** Shared frame for the staff sign-in steps (password, code, enrolment): the night stage, quieter, with one doorkeeper. */
export function StaffAuthShell({ eyebrow, title, children, wide }: { eyebrow: string; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="auth-stage relative flex min-h-dvh flex-col items-center overflow-hidden bg-navy-950 px-4 py-6 sm:py-10">
      <StageGlow />
      <div className="on-dark relative text-white [&_span_span]:text-white/75">
        <Logo />
      </div>
      <main className={`relative mt-32 w-full sm:mt-36 ${wide ? "max-w-xl" : "max-w-md"}`}>
        <ShopBuddy className="absolute -top-[7.25rem] left-1/2 h-32 -translate-x-1/2 animate-pop sm:-top-[8.25rem] sm:h-36" />
        <div className="relative animate-rise-in rounded-[var(--radius-panel)] bg-white p-6 shadow-e4 sm:p-9">
          <p className="text-sm font-medium text-graphite-600">{eyebrow}</p>
          <h1 className="mt-1 text-[2rem] font-bold leading-9 tracking-[-0.035em] text-navy-900">{title}</h1>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
