"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/components/ui";

/** Only implemented modules appear here — no dead links (UI spec §4). */
const items = [
  { href: "/app", label: "Overview", exact: true },
  { href: "/app/stores", label: "Stores", exact: false },
  { href: "/app/developers", label: "Developer Center", exact: false },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main navigation" className="flex flex-col gap-0.5 px-2">
      <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-graphite-300/70">Workspace</div>
      {items.map((i) => {
        const active = i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "rounded-md px-3 py-2 text-sm",
              active ? "bg-white/10 font-medium text-white" : "text-graphite-300 hover:bg-white/5 hover:text-white",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Accessible mobile drawer: menu button, Escape to close, focus returns to the trigger. */
export function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);

  // Close the drawer after navigation.
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={trigger}
        type="button"
        aria-label="Open navigation"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-graphite-300"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4">
          <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      {/* Portal: the sticky header uses backdrop-filter, which would otherwise become the
          containing block for this fixed overlay and clip it to the header's height. */}
      {open && createPortal(
        <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-navy-950/50"
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          />
          <div ref={panel} className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-navy-900">
            {children}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
