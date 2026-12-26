"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { switchStoreAction } from "@/server/actions/stores";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";
import { useStoreInView } from "@/components/store-in-view";

export interface SwitcherStore {
  id: string;
  name: string;
  platformLabel: string;
}

/**
 * Store switcher (disclosure popover). Closes on selection, route change, Escape (focus returns
 * to the button), outside click and when focus leaves it.
 */
export function StoreSwitcher({ stores, activeId: savedId }: { stores: SwitcherStore[]; activeId: string | null }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  // The header names the store on screen, not the one saved when the shell was last rendered.
  const inView = useStoreInView();
  const active = stores.find((s) => s.id === inView?.id) ?? stores.find((s) => s.id === savedId) ?? null;
  const activeId = active?.id ?? null;

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (open && e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Store: ${active ? active.name : "none selected"}. Switch store`}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex min-h-11 items-center gap-2 rounded-lg border border-graphite-300 bg-white pl-1.5 pr-2.5 text-sm shadow-e1 transition-colors duration-150 hover:border-graphite-400 hover:bg-graphite-50 md:min-h-10",
          open && "border-graphite-400 bg-graphite-50",
        )}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-50 text-accent-700">
          <Icon name="stores" size="sm" />
        </span>
        <span className="max-w-[8.5rem] truncate font-medium text-graphite-900 sm:max-w-[14rem]" data-testid="active-store">
          {active ? active.name : "Select store"}
        </span>
        <Icon name="chevronsUpDown" size="sm" className="text-graphite-500" />
      </button>
      <div
        id={panelId}
        data-testid="store-switcher-panel"
        hidden={!open}
        className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] origin-top-right animate-rise-in rounded-xl border border-graphite-200 bg-white p-1.5 shadow-e3"
      >
        <div className="px-3 pb-1.5 pt-2 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-graphite-500">Switch store</div>
        {stores.map((s) => (
          <form key={s.id} action={switchStoreAction} onSubmit={() => setOpen(false)}>
            <input type="hidden" name="storeId" value={s.id} />
            <button
              type="submit"
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition-colors duration-150 hover:bg-graphite-100 md:min-h-10"
              aria-current={s.id === activeId ? "true" : undefined}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon name="check" size="sm" className={s.id === activeId ? "text-accent-700" : "invisible"} />
                <span className={cx("truncate", s.id === activeId && "font-medium text-graphite-900")}>{s.name}</span>
              </span>
              <span className="shrink-0 rounded-full bg-graphite-100 px-2 py-0.5 text-xs text-graphite-600">{s.platformLabel}</span>
            </button>
          </form>
        ))}
        <Link
          href="/app/onboarding"
          onClick={() => setOpen(false)}
          className="mt-1.5 flex min-h-11 items-center gap-2 rounded-lg border-t border-graphite-200 px-3 text-sm font-medium text-accent-700 transition-colors duration-150 hover:bg-graphite-100 md:min-h-10"
        >
          <Icon name="add" size="sm" />
          Add store
        </Link>
      </div>
    </div>
  );
}
