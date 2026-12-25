"use client";

import { VoiceFace } from "@/components/studio/scenes";
import { HEX_COLOUR, type BrandProfileContent } from "@/lib/brand-profile";
import { S } from "./strings";

/** Black or white, whichever reads better on the colour (WCAG relative luminance). */
function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#0b1b33" : "#ffffff";
}

/** Business card, tag and speech bubble drawn from what is in the form right now (saved or not). */
export function BrandPreview({ draft }: { draft: BrandProfileContent }) {
  const colours = draft.brandColours.map((c) => c.trim()).filter((c) => HEX_COLOUR.test(c));
  const main = colours[0] ?? "#0b1b33";
  const second = colours[1] ?? "#ff5f9e";
  const ink = inkOn(main);
  const name = draft.brandName.trim() || S.previewUnnamed;
  return (
    <section aria-label={S.previewTitle} className="hue-pink rounded-[var(--radius-panel)] bg-hue-soft p-4 sm:p-5" data-testid="brand-preview">
      <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">{S.previewTitle}</h2>
      <div className="relative mt-4 pt-3">
        <span aria-hidden="true" className="absolute right-6 top-0 h-28 w-28 rotate-12 rounded-3xl transition-colors duration-500" style={{ background: second }} />
        <div className="relative -rotate-2 overflow-hidden rounded-[1.5rem] p-5 pb-6 shadow-e4 transition-[background-color,rotate] duration-500 ease-spring hover:rotate-0" style={{ background: main, color: ink }}>
          <span aria-hidden="true" className="absolute -bottom-12 -right-10 h-36 w-36 rounded-full transition-colors duration-500" style={{ background: second, opacity: 0.55 }} />
          <p className="relative min-h-20 break-words text-[2rem] font-bold leading-[1.02] tracking-[-0.045em]">{name}</p>
          <p className="relative mt-3 line-clamp-3 break-words text-sm leading-5">{draft.description.trim() || S.previewNoDescription}</p>
        </div>
      </div>
      {colours.length > 0 && (
        <div aria-hidden="true" className="mt-5 flex gap-1.5">
          {colours.map((c, i) => (
            <span key={i} className="h-10 flex-1 animate-pop rounded-xl ring-1 ring-inset ring-navy-900/10" style={{ background: c }} />
          ))}
        </div>
      )}
      <div className="mt-5 flex items-end gap-3">
        <VoiceFace key={draft.voice ?? "none"} voice={draft.voice ?? "simple"} className="h-16 w-16 shrink-0 animate-pop" />
        <div className="relative min-w-0 flex-1 rounded-[1.25rem] rounded-bl-sm bg-white px-4 py-3 shadow-e2" aria-live="polite">
          {draft.voice ? (
            <>
              <p className="text-xs font-semibold text-hue-ink">{S.previewExample(S.voiceNames[draft.voice] ?? draft.voice)}</p>
              <p className="mt-1 text-[0.9375rem] font-medium leading-5 text-navy-900">{S.voiceSamples[draft.voice]}</p>
            </>
          ) : (
            <p className="text-sm text-graphite-700">{S.previewNoVoice}</p>
          )}
        </div>
      </div>
    </section>
  );
}
