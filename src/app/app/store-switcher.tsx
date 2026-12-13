"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { switchStoreAction } from "@/server/actions/stores";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";

export interface SwitcherStore {
  id: string;
  name: string;
  platformLabel: string;
}

/**
 * Store switcher (disclosure popover). Closes on selection, route change, Escape (focus returns
 * to the button), outside click and when focus leaves it.
 */
export function StoreSwitcher({ stores, activeId }: { stores: SwitcherStore[]; activeId: string | null }) {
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

  const active = stores.find((s) => s.id === activeId) ?? null;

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
        className="flex min-h-11 items-center gap-2 rounded-md border border-graphite-300 px-3 text-sm hover:bg-graphite-100 md:min-h-9"
      >
        <Icon name="stores" size="sm" className="text-graphite-500" />
        <span className="max-w-[9rem] truncate font-medium sm:max-w-[14rem]" data-testid="active-store">
          {active ? active.name : "Select store"}
        </span>
        <Icon name="expand" size="sm" className={cx("text-graphite-500 transition-transform", open && "rotate-180")} />
      </button>
      <div
        id={panelId}
        data-testid="store-switcher-panel"
        hidden={!open}
        className="absolute right-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-graphite-200 bg-white p-1 shadow-lg"
      >
        <div className="px-3 pb-1 pt-2 text-xs font-medium text-graphite-500">Switch store</div>
        {stores.map((s) => (
          <form key={s.id} action={switchStoreAction} onSubmit={() => setOpen(false)}>
            <input type="hidden" name="storeId" value={s.id} />
            <button
              type="submit"
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded px-3 text-left text-sm hover:bg-graphite-100 md:min-h-9"
              aria-current={s.id === activeId ? "true" : undefined}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon name="check" size="sm" className={s.id === activeId ? "text-accent-600" : "invisible"} />
                <span className="truncate">{s.name}</span>
              </span>
              <span className="shrink-0 text-xs text-graphite-500">{s.platformLabel}</span>
            </button>
          </form>
        ))}
        <Link
          href="/app/onboarding"
          onClick={() => setOpen(false)}
          className="mt-1 flex min-h-11 items-center gap-2 rounded border-t border-graphite-200 px-3 text-sm font-medium text-accent-700 hover:bg-graphite-100 md:min-h-9"
        >
          <Icon name="add" size="sm" />
          Add store
        </Link>
      </div>
    </div>
  );
}
