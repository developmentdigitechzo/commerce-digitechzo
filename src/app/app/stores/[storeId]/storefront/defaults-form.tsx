"use client";

import { useActionState } from "react";
import { reapplyDefaultsAction } from "@/server/actions/storefront";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function DefaultsForm({ storeId }: { storeId: string }) {
  const [state, action] = useActionState(reapplyDefaultsAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="storeId" value={storeId} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton variant="secondary" pendingLabel="Restoring…">Restore missing defaults</SubmitButton>
      </div>
    </form>
  );
}
