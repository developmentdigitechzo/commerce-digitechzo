"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { discardStudioDraftAction } from "@/server/actions/studio";

export function DiscardDraft({ storeId, draftId, title }: { storeId: string; draftId: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const discard = () => {
    if (!window.confirm(`Discard the unfinished product "${title}"? Photos you did not use are deleted.`)) return;
    start(async () => {
      try {
        const r = await discardStudioDraftAction(storeId, draftId);
        setError(r.ok ? null : r.message);
        if (r.ok) router.refresh();
      } catch {
        setError("Not discarded. Check your connection and try again.");
      }
    });
  };
  return (
    <>
      <button type="button" onClick={discard} disabled={pending} aria-label={`Discard ${title}`} className="inline-flex min-h-11 items-center px-1 font-medium text-graphite-700 underline-offset-4 hover:underline disabled:opacity-60 md:min-h-8">
        {pending ? "Discarding…" : "Discard"}
      </button>
      {error && <span role="alert" className="block text-xs text-danger-700">{error}</span>}
    </>
  );
}
