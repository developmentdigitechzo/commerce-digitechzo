"use client";

import { useActionState } from "react";
import { revertBrandAction, type BrandFormState } from "@/server/actions/brand";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { S } from "./strings";

export function RestoreForm({ storeId, version, currentVersion }: { storeId: string; version: number; currentVersion: number }) {
  const [state, action] = useActionState<BrandFormState, FormData>(revertBrandAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="expectedVersion" value={currentVersion} />
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <div>
        <SubmitButton variant="secondary" size="sm" pendingLabel={S.restoring}>
          {S.restore}
        </SubmitButton>
      </div>
    </form>
  );
}
