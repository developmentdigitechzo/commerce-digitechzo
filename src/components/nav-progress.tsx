"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** A click that never changes the address (a failed request) must not leave the bar running for ever. */
const GIVE_UP_MS = 12_000;

/** The address a plain left click on this link will move to inside the app, or null when the page will not change. */
function destination(e: MouseEvent): string | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download") || (a.target && a.target !== "_self")) return null;
  const to = new URL(a.href, location.href);
  if (to.origin !== location.origin || to.pathname.startsWith("/api/")) return null;
  const next = to.pathname + to.search;
  return next === location.pathname + location.search ? null : next;
}

/**
 * Answers every link click at once: a thin bar runs along the top until the next page is on screen.
 * Without it a slow server makes a working button look dead (Status spec: immediate acknowledgement).
 */
export function NavProgress() {
  const address = `${usePathname()}?${useSearchParams()}`;
  const [seen, setSeen] = useState(address);
  const [busy, setBusy] = useState(false);
  if (seen !== address) {
    setSeen(address);
    setBusy(false);
  }

  useEffect(() => {
    // Capture phase: next/link cancels the browser's own navigation, so a later listener could not tell the cases apart.
    const onClick = (e: MouseEvent) => {
      if (destination(e)) setBusy(true);
    };
    const stop = () => setBusy(false);
    document.addEventListener("click", onClick, true);
    window.addEventListener("pageshow", stop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pageshow", stop);
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [busy]);

  if (!busy) return null;
  return (
    <div role="progressbar" aria-label="Opening page" data-testid="nav-progress" className="nav-progress">
      <span />
    </div>
  );
}
