"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { AssistantChat } from "./chat";

/**
 * The assistant, one tap away on every admin screen: a floating button that opens a side panel on desktop (on phones the
 * centre tab of the bottom bar opens the full assistant page instead, so there is only one assistant button). Hidden on the full assistant page (it would be a duplicate).
 */
export function AssistantLauncher() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const hidden = pathname === "/app/assistant" || pathname.startsWith("/app/onboarding/chat");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (hidden) return null;
  return (
    <>
      {!open && (
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-label="Ask assistant"
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] right-4 z-30 md:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] md:right-6 hidden md:inline-flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-navy-900 px-3 text-sm font-medium text-white shadow-lg shadow-navy-950/20 hover:bg-navy-800 sm:px-4"
          data-testid="assistant-launcher"
        >
          <Icon name="ai" className="text-accent-500" />
          <span className="hidden sm:inline">Ask assistant</span>
        </button>
      )}
      {open && (
        <div
          role="dialog"
          aria-label="Assistant"
          className="fixed inset-0 z-40 flex flex-col bg-white shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[26rem] sm:border-l sm:border-graphite-200"
          data-testid="assistant-panel"
        >
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-graphite-200 px-3">
            <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent-50 text-accent-700">
              <Icon name="ai" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-navy-900">Assistant</div>
              <div className="truncate text-xs text-graphite-500">Chat or voice — I do the work</div>
            </div>
            <Link href="/app/assistant" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-accent-700 hover:underline" onClick={() => setOpen(false)}>
              Full page
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                requestAnimationFrame(() => trigger.current?.focus());
              }}
              aria-label="Close assistant"
              className="inline-flex size-11 items-center justify-center rounded-md text-graphite-700 hover:bg-graphite-100"
              data-testid="assistant-close"
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <AssistantChat variant="panel" autoFocus />
          </div>
        </div>
      )}
    </>
  );
}
