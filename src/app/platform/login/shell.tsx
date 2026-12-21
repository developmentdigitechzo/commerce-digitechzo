import type { ReactNode } from "react";
import { Card, Logo } from "@/components/ui";

/** Shared frame for the staff sign-in steps (password, code, enrolment). */
export function StaffAuthShell({ eyebrow, title, children, wide }: { eyebrow: string; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-graphite-50 px-5 py-10">
      <div className="mb-8 text-navy-900">
        <Logo />
      </div>
      <main className={wide ? "w-full max-w-xl" : "w-full max-w-md"}>
        <Card className="p-6 sm:p-8">
          <p className="text-xs font-medium text-graphite-500">{eyebrow}</p>
          <h1 className="mt-0.5 text-xl font-semibold text-navy-900">{title}</h1>
          <div className="mt-6">{children}</div>
        </Card>
      </main>
    </div>
  );
}
