"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { StatusGlyph } from "@/components/icons";
import type { IntegrationStatus } from "@/server/db/schema";

const WATCH: IntegrationStatus[] = ["authorization_pending", "validating", "syncing", "reconnecting"];

/**
 * While a connection is waiting on an external party, poll the authoritative
 * status endpoint and refresh the page when it changes. Polling stops when the
 * tab is hidden and when a settled state is reached (cost directive: no tight loops).
 */
export function StatusWatcher({ storeId, status }: { storeId: string; status: IntegrationStatus }) {
  const router = useRouter();
  useEffect(() => {
    if (!WATCH.includes(status)) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 3000;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(`/api/app/stores/${storeId}/status`, { cache: "no-store" });
          if (res.ok) {
            const data = (await res.json()) as { integrationStatus: IntegrationStatus | null };
            if (data.integrationStatus && data.integrationStatus !== status) {
              router.refresh();
              return;
            }
          }
        } catch {
          /* network blip — keep polling with backoff */
        }
      }
      delay = Math.min(delay * 1.5, 30000);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [storeId, status, router]);

  if (!WATCH.includes(status)) return null;
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-graphite-500">
      <StatusGlyph icon="spinner" />
      Waiting for the first event. This page updates automatically.
    </p>
  );
}
