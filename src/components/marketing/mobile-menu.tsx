"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { HEADER_ACTIONS, HEADER_NAV, PRIMARY_CTAS } from "@/content/marketing/site";

/**
 * Mobile navigation. It is a native <details> element, so it opens and closes by tap, Enter or Space
 * with JavaScript switched off. The script only adds two conveniences: close on navigation and on Escape.
 */
export function MobileMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (e.key === "Escape" && el?.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const item = "flex min-h-12 items-center rounded-md px-3 text-base text-graphite-900 hover:bg-graphite-100";

  return (
    <details ref={ref} className="group lg:hidden" data-testid="mobile-menu">
      <summary
        className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-md text-navy-900 hover:bg-graphite-100 [&::-webkit-details-marker]:hidden"
        aria-label={HEADER_ACTIONS.menuLabel}
      >
        <Icon name="menu" size="lg" className="group-open:hidden" />
        <Icon name="close" size="lg" className="hidden group-open:block" />
      </summary>
      <div className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-graphite-200 bg-white px-5 pb-6 pt-2 shadow-lg">
        <nav aria-label={HEADER_ACTIONS.mobileNavLabel}>
          <ul className="flex flex-col">
            {HEADER_NAV.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={item} aria-current={pathname === l.href ? "page" : undefined}>
                  {l.label}
                </Link>
              </li>
            ))}
            <li className="mt-2 border-t border-graphite-200 pt-2">
              <Link href={HEADER_ACTIONS.signIn.href} className={item}>
                {HEADER_ACTIONS.signIn.label}
              </Link>
            </li>
          </ul>
        </nav>
        <div className="mt-3 flex flex-col gap-2">
          <Link
            href={PRIMARY_CTAS.create.href}
            className="inline-flex min-h-12 items-center justify-center rounded-md bg-navy-900 px-4 text-base font-medium text-white hover:bg-navy-800"
          >
            {PRIMARY_CTAS.create.label}
          </Link>
          <Link
            href={PRIMARY_CTAS.connect.href}
            className="inline-flex min-h-12 items-center justify-center rounded-md border border-graphite-300 bg-white px-4 text-base font-medium text-navy-900 hover:bg-graphite-100"
          >
            {PRIMARY_CTAS.connect.label}
          </Link>
        </div>
      </div>
    </details>
  );
}
