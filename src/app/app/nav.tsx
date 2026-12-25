"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

/**
 * Only modules that exist today appear here — no dead links, no "coming soon" items (UI spec §4).
 * Grouped by task; extend a group when a module ships.
 */
const groups: { label: string; items: { href: string; label: string; icon: IconName; exact?: boolean }[] }[] = [
  {
    label: "Workspace",
    items: [
      { href: "/app", label: "Overview", icon: "overview", exact: true },
      { href: "/app/assistant", label: "Assistant", icon: "ai" },
      { href: "/app/stores", label: "Stores", icon: "stores" },
      { href: "/app/usage", label: "Usage", icon: "analytics" },
    ],
  },
  {
    label: "Connections",
    items: [
      { href: "/app/developers", label: "Developer Center", icon: "developers" },
      { href: "/app/settings/ai", label: "AI provider", icon: "settings" },
    ],
  },
];

export function NavLinks({ showUsage = false, showTeam = false }: { showUsage?: boolean; showTeam?: boolean }) {
  const pathname = usePathname();
  const visible = showTeam
    ? groups.map((g) => (g.label === "Workspace" ? { ...g, items: [...g.items, { href: "/app/team", label: "Team", icon: "team" as const }] } : g))
    : groups;
  return (
    <nav aria-label="Main navigation" className="flex flex-col gap-4 px-2 py-1">
      {visible.map((g) => ({ ...g, items: g.items.filter((i) => showUsage || i.href !== "/app/usage") })).map((g) => (
        <div key={g.label}>
          <div className="px-3 pb-1 text-xs font-medium text-graphite-300/70">{g.label}</div>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const active = i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm lg:min-h-9",
                      active ? "bg-white/10 font-medium text-white" : "text-graphite-300 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Icon name={i.icon} className={active ? "text-accent-500" : undefined} />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Accessible mobile/tablet drawer: modal dialog with a real focus trap, inert background,
 * Escape to close, scroll lock and focus returned to the trigger.
 */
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
    const triggerEl = trigger.current;
    const focusables = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.getClientRects().length > 0);

    // Make everything behind the drawer inert (not focusable, not exposed to assistive tech).
    const made: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el.hasAttribute("data-drawer-root") || el.tagName === "SCRIPT" || el.tagName === "NEXT-ROUTE-ANNOUNCER") continue;
      if (!el.hasAttribute("inert")) {
        el.setAttribute("inert", "");
        made.push(el);
      }
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusables()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && !!panel.current?.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = (e: MediaQueryListEvent) => e.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    return () => {
      document.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
      made.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = prevOverflow;
      triggerEl?.focus();
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={trigger}
        type="button"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex h-11 w-11 items-center justify-center rounded-md border border-graphite-300 hover:bg-graphite-100"
      >
        <Icon name="menu" />
      </button>
      {/* Portal: the sticky header uses backdrop-filter, which would otherwise become the
          containing block for this fixed overlay and clip it to the header's height. */}
      {open &&
        createPortal(
          <div data-drawer-root className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Navigation">
            <div aria-hidden="true" className="absolute inset-0 bg-navy-950/50" onClick={() => setOpen(false)} />
            <div ref={panel} className="on-dark relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-navy-900">
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setOpen(false)}
                className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-md text-graphite-300 hover:bg-white/10 hover:text-white"
              >
                <Icon name="close" />
              </button>
              {children}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
