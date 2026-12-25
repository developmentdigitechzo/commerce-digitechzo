import type { ReactNode } from "react";

/** One drawn object per industry, keyed by the industry name used in the content. Decorative, coloured by the parent hue. */
const H = "var(--h)";
const INK = "var(--h-ink)";
const NAVY = "var(--color-navy-900)";

const art: Record<string, { hue: string; draw: ReactNode }> = {
  "Apparel and fashion": {
    hue: "hue-coral",
    draw: (
      <>
        <path d="M80 12v10M56 32q24-22 48 0" fill="none" stroke={NAVY} strokeWidth="5" strokeLinecap="round" />
        <g className="animate-bob">
          <path d="M58 30q22 16 44 0l34 20-14 26-12-6v42H50V70l-12 6-14-26z" fill={H} />
          <path d="M58 30q22 16 44 0" fill="none" stroke={INK} strokeWidth="5" />
          <path d="M66 74q14 10 28 0" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          <circle cx="70" cy="62" r="3.5" fill="#fff" />
          <circle cx="90" cy="62" r="3.5" fill="#fff" />
        </g>
      </>
    ),
  },
  "Cosmetics and beauty": {
    hue: "hue-pink",
    draw: (
      <>
        <g className="animate-bob">
          <path d="M38 54V34l20-14v34z" fill={H} />
          <rect x="34" y="54" width="28" height="16" rx="3" fill="#fff" />
          <rect x="30" y="68" width="36" height="42" rx="7" fill={NAVY} />
        </g>
        <circle cx="106" cy="76" r="32" fill={INK} />
        <circle cx="106" cy="76" r="22" fill="#fff" />
        <path d="M94 84a16 16 0 0 1 16-20" fill="none" stroke={H} strokeWidth="5" strokeLinecap="round" />
        <path d="m134 24 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill={H} className="animate-twinkle" />
      </>
    ),
  },
  "Electronics and gadgets": {
    hue: "hue-sky",
    draw: (
      <>
        <path d="M40 74a40 40 0 0 1 80 0" fill="none" stroke={NAVY} strokeWidth="9" />
        <g className="animate-bob">
          <rect x="28" y="66" width="26" height="42" rx="12" fill={H} />
          <rect x="106" y="66" width="26" height="42" rx="12" fill={H} />
        </g>
        <path d="M68 86v10M80 78v26M92 86v10" stroke={INK} strokeWidth="6" strokeLinecap="round" className="animate-twinkle" />
      </>
    ),
  },
  Footwear: {
    hue: "hue-marigold",
    draw: (
      <g className="animate-slide">
        <path d="M22 50q18 12 34 0l26 26q12 8 34 8a18 18 0 0 1 18 18H22z" fill={H} />
        <path d="M18 98h118v5a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8z" fill={NAVY} />
        <path d="m62 66 10-8M72 76l10-8M83 84l9-8" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      </g>
    ),
  },
  Jewellery: {
    hue: "hue-violet",
    draw: (
      <>
        <circle cx="80" cy="82" r="28" fill="none" stroke="#ffb52e" strokeWidth="9" />
        <g className="animate-bob">
          <path d="M60 22h40l12 14-32 30-32-30z" fill={H} />
          <path d="M48 36h64M68 36l12 30 12-30-6-14H74z" fill="none" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
        </g>
        <path d="m128 30 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill={INK} className="animate-twinkle" />
        <path d="m28 52 3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill={H} className="animate-twinkle [animation-delay:800ms]" />
      </>
    ),
  },
  "Packaged food": {
    hue: "hue-green",
    draw: (
      <>
        <rect x="30" y="38" width="44" height="72" rx="12" fill={H} />
        <rect x="34" y="24" width="36" height="16" rx="5" fill={NAVY} />
        <rect x="30" y="62" width="44" height="26" fill="#fff" />
        <circle cx="52" cy="75" r="7" fill={INK} className="animate-bob" />
        <g className="animate-bob [animation-delay:500ms]">
          <path d="M84 48h48l-6 62H90z" fill={INK} />
          <path d="M84 48l6-12 6 12 6-12 6 12 6-12 6 12 6-12 6 12z" fill="#ffb52e" />
          <path d="M98 76q10 8 20 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        </g>
      </>
    ),
  },
};

export const hasIndustryArt = (name: string) => name in art;
export const industryHue = (name: string) => art[name]?.hue ?? "hue-teal";

export function IndustryArt({ name, className }: { name: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 160 120" className={`art ${className ?? ""}`}>
      {art[name]?.draw}
    </svg>
  );
}
