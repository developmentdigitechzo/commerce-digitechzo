"use client";

import { useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui";

const KEY = "dtz_workspace";

/**
 * Tabs share one sign-in, so switching workspace in one tab also moves the others. A page still showing the old
 * workspace is covered until it is reloaded: its forms would otherwise be saved in the new one. This is a guard
 * against mistakes; permissions are always checked on the server.
 */
export function WorkspaceGuard({ tenantId }: { tenantId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const check = useCallback((value: string | null) => {
    if (value && value !== tenantId) {
      if (!dialog.current?.open) dialog.current?.showModal();
    } else if (dialog.current?.open) dialog.current.close();
  }, [tenantId]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, tenantId);
    } catch {
      return;
    }
    const onStorage = (e: StorageEvent) => e.key === KEY && check(e.newValue);
    // A page brought back by the Back button heard nothing while it was away.
    const onShow = () => check(localStorage.getItem(KEY));
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onShow);
    };
  }, [tenantId, check]);
  return (
    <dialog ref={dialog} onCancel={(e) => e.preventDefault()} onClose={() => check(localStorage.getItem(KEY)) /* browsers let repeated Escape close it */} aria-labelledby="ws-guard-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[var(--radius-panel)] bg-white p-6 shadow-e4 backdrop:bg-navy-900/50" data-testid="workspace-guard">
      <h2 id="ws-guard-title" className="text-xl font-bold tracking-tight text-navy-900">You opened another workspace</h2>
      <p className="mt-2 text-sm leading-6 text-graphite-700">This tab still shows the earlier one. Continue in the workspace you opened in the other tab. Anything typed here and not saved is not carried over.</p>
      {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load is the point: nothing of the old workspace may stay on screen */}
      <Button className="mt-5" onClick={() => window.location.assign("/app")}>Continue</Button>
    </dialog>
  );
}
