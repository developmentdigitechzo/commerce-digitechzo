"use client";

import { useActionState } from "react";
import { applyTemplateAction, rollbackTemplateAction } from "@/server/actions/templates";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function ApplyForm({ storeId, templateId, mode, expectedVersion, label, nextVersion }: { storeId: string; templateId: string; mode: "additive" | "override"; expectedVersion: number; label: string; nextVersion: number }) {
  const [state, action] = useActionState(applyTemplateAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="apply-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      {state.message && <Alert tone="danger">{state.message}</Alert>}
      <div>
        <SubmitButton pendingLabel="Applying…">{label}</SubmitButton>
        <p className="mt-2 text-xs text-graphite-500">Creates configuration version {nextVersion}. You can roll back from the version history.</p>
      </div>
    </form>
  );
}

export function RollbackForm({ storeId, version, expectedVersion, nextVersion }: { storeId: string; version: number; expectedVersion: number; nextVersion: number }) {
  const [state, action] = useActionState(rollbackTemplateAction, { ok: false });
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="rollback-form">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="expectedVersion" value={expectedVersion} />
      {state.message && <Alert tone="danger">{state.message}</Alert>}
      <div>
        <SubmitButton variant="secondary" pendingLabel="Restoring…">{`Restore version ${version}`}</SubmitButton>
        <p className="mt-2 text-xs text-graphite-500">Creates configuration version {nextVersion}; version history is never deleted.</p>
      </div>
    </form>
  );
}
