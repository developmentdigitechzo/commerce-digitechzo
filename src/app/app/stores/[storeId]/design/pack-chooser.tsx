"use client";

import { useActionState } from "react";
import { createDraftAction } from "@/server/actions/design";
import { Alert, cx } from "@/components/ui";
import { MiniStore } from "@/components/studio/mini-store";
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
      <ul className="stagger grid gap-5 md:grid-cols-2">
        {packs.map((p, i) => (
          <li
            key={p.id}
            className={cx(i % 2 ? "hue-sky" : "hue-coral", "group/pack relative flex flex-col overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2", p.id === suggestedId && "ring-[3px] ring-hue-ink")}
            data-testid={`pack-${p.id}`}
          >
            <div className="relative h-64 overflow-hidden bg-hue-soft px-7 pt-7 sm:px-10">
              <span aria-hidden="true" className="absolute -bottom-20 -left-16 h-64 w-64 rounded-full bg-hue opacity-60" />
              <MiniStore t={p.tokens} name={p.name} font={p.displayFont} sections={p.sections} size="0.74rem" className="relative rounded-t-2xl shadow-e4 transition-transform duration-700 ease-standard group-hover/pack:-translate-y-14" />
            </div>
            <div className="flex flex-1 flex-col gap-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-2xl font-bold leading-7 tracking-[-0.02em] text-navy-900" style={{ fontFamily: p.displayFont }}>{p.name}</h3>
              {p.id === suggestedId && <span className="rounded-full bg-hue-soft px-2.5 py-1 text-xs font-semibold text-hue-ink">{S.packSuggested}</span>}
            </div>
            <p className="text-sm leading-6 text-graphite-700">{p.description}</p>
            <div className="mb-1 mt-auto flex items-center gap-3 pt-1">
              <span className="flex -space-x-2" role="img" aria-label={S.packSwatches}>
                {[p.tokens.bg, p.tokens.surface, p.tokens.primary, p.tokens.accent].map((c, i) => (
                  <span key={i} className="h-9 w-9 rounded-full border-[3px] border-white shadow-e2" style={{ background: c }} />
                ))}
              </span>
              <span className="text-xs font-medium text-graphite-600">{S.packSections(p.sectionCount)}</span>
            </div>
            <form action={action}>
              <input type="hidden" name="storeId" value={storeId} />
              <input type="hidden" name="packId" value={p.id} />
              <SubmitButton variant={p.id === suggestedId ? "primary" : "secondary"} className="w-full" pendingLabel={S.packStarting}>
                <span data-testid={`start-${p.id}`}>{S.packStart}</span>
              </SubmitButton>
            </form>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
