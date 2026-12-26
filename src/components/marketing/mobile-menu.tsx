"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { tileHue } from "./look";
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
    // Close on the tap itself: on a slow connection, or when the link is the page already open, the path does not change.
    const onLink = (e: MouseEvent) => {
      if ((e.target as Element).closest("a[href]") && ref.current) ref.current.open = false;
    };
    const el = ref.current;
    document.addEventListener("keydown", onKey);
    el?.addEventListener("click", onLink);
    return () => {
      document.removeEventListener("keydown", onKey);
      el?.removeEventListener("click", onLink);
    };
  }, []);

  const item = "flex min-h-12 items-center justify-between rounded-2xl px-4 text-xl font-bold tracking-[-0.02em] text-navy-900 transition-transform duration-200 ease-spring hover:bg-hue-soft active:scale-[0.97] aria-[current=page]:bg-hue-soft aria-[current=page]:text-hue-ink";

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
          <ul className="stagger flex flex-col">
            {HEADER_NAV.map((l, i) => (
              <li key={l.href} className={tileHue(i)}>
                <Link href={l.href} className={item} aria-current={pathname === l.href ? "page" : undefined}>
                  {l.label}
                  <span aria-hidden="true" className="h-3 w-3 rounded-full bg-hue" />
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
            className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-navy-900 px-4 text-base font-semibold text-white hover:bg-navy-800"
          >
            {PRIMARY_CTAS.create.label}
          </Link>
          <Link
            href={PRIMARY_CTAS.connect.href}
            className="inline-flex min-h-12 items-center justify-center rounded-2xl border-2 border-navy-900 bg-white px-4 text-base font-semibold text-navy-900 hover:bg-graphite-100"
          >
            {PRIMARY_CTAS.connect.label}
          </Link>
        </div>
      </div>
    </details>
  );
}
