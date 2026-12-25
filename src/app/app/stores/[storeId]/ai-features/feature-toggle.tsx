"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, Button, cx, inputClass } from "@/components/ui";
import { setAiFeatureAction } from "@/server/actions/studio";

interface Props {
  storeId: string;
  featureKey: string;
  enabled: boolean;
  dailyCap: number;
  live: boolean;
  usable: boolean;
  canManage: boolean;
}

export function FeatureToggle({ storeId, featureKey, enabled, dailyCap, live, usable, canManage }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cap, setCap] = useState(String(dailyCap));
  const [error, setError] = useState<string | null>(null);

  const set = (on: boolean) =>
    start(async () => {
      setError(null);
      const r = await setAiFeatureAction(storeId, featureKey, on, Number.parseInt(cap, 10));
      if (!r.ok) setError(r.message);
      router.refresh();
    });

  return (
    <div className="mt-auto flex flex-col gap-2 rounded-2xl bg-hue-soft p-3.5" data-testid="feature-toggle">
      <p className="flex items-center gap-2 text-sm font-semibold text-navy-900" data-testid="feature-live-state">
        <span aria-hidden="true" className={cx("h-2.5 w-2.5 shrink-0 rounded-full", live ? "animate-pop bg-success-700" : "border-2 border-graphite-500")} />
        {live ? "On: shoppers can use it." : enabled ? "Switched on, but not running: it needs an AI key." : "Off: shoppers do not see it."}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {!canManage ? (
        <p className="text-xs text-graphite-700">Only an owner or admin can switch this on or off.</p>
      ) : !usable && !enabled ? (
        <p className="text-xs text-graphite-700">It can be switched on after an AI key that supports images is added.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-graphite-700">
            Most uses per day
            <input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} maxLength={5} className={cx(inputClass(), "w-28")} />
          </label>
          {enabled ? (
            <Button variant="secondary" disabled={pending} onClick={() => set(false)}>Switch off</Button>
          ) : (
            <Button disabled={pending} onClick={() => set(true)}>Switch on</Button>
          )}
        </div>
      )}
    </div>
  );
}
