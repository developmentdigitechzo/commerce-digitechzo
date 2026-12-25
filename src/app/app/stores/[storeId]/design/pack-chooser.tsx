"use client";

import { useActionState } from "react";
import { createDraftAction } from "@/server/actions/design";
import { Alert, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { PackCard } from "./pack-cards";
import { S } from "./strings";


/** Pick an industry design pack and build the first draft from the store's real data. Writes nothing public. */
export function PackChooser({ storeId, packs, suggestedId, replacing }: { storeId: string; packs: PackCard[]; suggestedId: string | null; replacing: boolean }) {
  const [state, action] = useActionState(createDraftAction, { ok: false });
  return (
    <div className="flex flex-col gap-3" data-testid="pack-chooser">
      {replacing && <Alert tone="warning">{S.packChangeWarn}</Alert>}
      {state.message && <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>}
      <ul className="grid gap-3 md:grid-cols-2">
        {packs.map((p) => (
          <li key={p.id} className={cx("flex flex-col gap-3 rounded-[var(--radius-card)] border bg-white p-4", p.id === suggestedId ? "border-accent-600" : "border-graphite-200")} data-testid={`pack-${p.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-navy-900" style={{ fontFamily: p.displayFont }}>{p.name}</h3>
              {p.id === suggestedId && <span className="rounded-md border border-accent-600/30 bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">{S.packSuggested}</span>}
            </div>
            <p className="text-sm text-graphite-700">{p.description}</p>
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-40 overflow-hidden rounded border border-graphite-200" role="img" aria-label={S.packSwatches}>
                {p.swatches.map((c, i) => (
                  <span key={i} className="flex-1" style={{ background: c }} />
                ))}
              </span>
              <span className="text-xs text-graphite-500">{S.packSections(p.sectionCount)}</span>
            </div>
            <form action={action}>
              <input type="hidden" name="storeId" value={storeId} />
              <input type="hidden" name="packId" value={p.id} />
              <SubmitButton variant={p.id === suggestedId ? "primary" : "secondary"} pendingLabel={S.packStarting}>
                <span data-testid={`start-${p.id}`}>{S.packStart}</span>
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
