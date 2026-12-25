import type { ReactNode } from "react";
import { SiteFooter } from "./site-footer";
import { SiteHeader, SkipLink } from "./site-header";

/** Public page frame: skip link, header, `<main id="main">`, footer. */
export function MarketingShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <SkipLink />
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
