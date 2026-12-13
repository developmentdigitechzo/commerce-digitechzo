"use client";

import { useActionState } from "react";
import { publishStoreAction } from "@/server/actions/stores";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function PublishForm({ storeId, blockers, canPublish }: { storeId: string; blockers: string[]; canPublish: boolean }) {
  const [state, action] = useActionState(publishStoreAction, { ok: false });
  const blocked = blockers.length > 0;
  return (
    <form action={action} className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="storeId" value={storeId} />
      {blocked && (
        <p className="text-sm text-graphite-700" data-testid="publish-blockers">
          Publishing is blocked until these required steps are complete: {blockers.join(", ")}.
        </p>
      )}
      {!canPublish && <p className="text-sm text-graphite-700">Your role cannot publish stores.</p>}
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <SubmitButton pendingLabel="Publishing…" disabled={blocked || !canPublish}>
        Publish store
      </SubmitButton>
    </form>
  );
}
