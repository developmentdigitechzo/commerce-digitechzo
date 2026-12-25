import type { ReactNode } from "react";
import type { SceneName } from "@/lib/page-look";

/*
 * Original illustration set (DESIGN.md §m). Geometric shapes only, coloured by the hue of the parent, with one
 * small looping movement each. Always decorative: aria-hidden, no text, no numbers that could read as data.
 */
const H = "var(--h)";
const INK = "var(--h-ink)";
const NAVY = "var(--color-navy-900)";

const scenes: Record<SceneName, ReactNode> = {
  orders: (
    <>
      <g className="animate-bob">
        <path d="M46 44h56l6 54a6 6 0 0 1-6 7H46a6 6 0 0 1-6-7z" fill={H} />
        <path d="M58 52V38a16 16 0 0 1 32 0v14" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        <circle cx="64" cy="70" r="3.5" fill={NAVY} className="animate-blink" />
        <circle cx="84" cy="70" r="3.5" fill={NAVY} className="animate-blink" />
        <path d="M66 82q8 7 16 0" fill="none" stroke={NAVY} strokeWidth="3.5" strokeLinecap="round" />
      </g>
      <g className="animate-pop [animation-delay:350ms]">
        <circle cx="114" cy="40" r="15" fill={NAVY} />
        <path d="m107 40 5 5 9-10" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </>
  ),
  products: (
    <>
      <rect x="22" y="98" width="116" height="7" rx="3.5" fill={INK} />
      <rect x="32" y="62" width="34" height="36" rx="7" fill={H} className="animate-grow from-bottom" />
      <path d="M44 62h10v13l-5-4-5 4z" fill="#fff" />
      <g className="animate-bob">
        <rect x="72" y="42" width="28" height="56" rx="9" fill={NAVY} />
        <rect x="79" y="32" width="14" height="12" rx="4" fill={INK} />
        <rect x="76" y="62" width="20" height="18" rx="4" fill="#fff" />
      </g>
      <circle cx="120" cy="84" r="14" fill="#fff" className="animate-bob [animation-delay:600ms]" />
      <circle cx="120" cy="84" r="6" fill={H} className="animate-bob [animation-delay:600ms]" />
    </>
  ),
  customers: (
    <>
      <g className="animate-bob [animation-delay:500ms]">
        <path d="M22 105a22 22 0 0 1 44 0z" fill={INK} />
        <circle cx="44" cy="68" r="14" fill="#fff" />
        <circle cx="40" cy="67" r="2.2" fill={NAVY} />
        <circle cx="49" cy="67" r="2.2" fill={NAVY} />
      </g>
      <g className="animate-bob [animation-delay:900ms]">
        <path d="M94 105a22 22 0 0 1 44 0z" fill={NAVY} />
        <circle cx="116" cy="68" r="14" fill="#fff" />
        <circle cx="111" cy="67" r="2.2" fill={NAVY} />
        <circle cx="120" cy="67" r="2.2" fill={NAVY} />
      </g>
      <g className="animate-bob">
        <path d="M50 105a30 30 0 0 1 60 0z" fill={H} />
        <circle cx="80" cy="54" r="19" fill="#fff" />
        <circle cx="73" cy="52" r="3" fill={NAVY} className="animate-blink" />
        <circle cx="87" cy="52" r="3" fill={NAVY} className="animate-blink" />
        <path d="M74 61q6 5 12 0" fill="none" stroke={NAVY} strokeWidth="3" strokeLinecap="round" />
      </g>
    </>
  ),
  money: (
    <>
      <rect x="26" y="78" width="20" height="27" rx="6" fill="#fff" className="animate-grow from-bottom" />
      <rect x="52" y="62" width="20" height="43" rx="6" fill={H} className="animate-grow from-bottom [animation-delay:120ms]" />
      <rect x="78" y="44" width="20" height="61" rx="6" fill={NAVY} className="animate-grow from-bottom [animation-delay:240ms]" />
      <g className="animate-float">
        <circle cx="122" cy="46" r="18" fill={INK} />
        <circle cx="122" cy="46" r="11" fill="none" stroke="#fff" strokeWidth="3" />
      </g>
      <ellipse cx="122" cy="101" rx="13" ry="4" fill={INK} opacity="0.18" />
    </>
  ),
  shop: (
    <>
      <rect x="36" y="54" width="88" height="51" rx="8" fill="#fff" />
      <path d="M30 34h100l8 22H22z" fill={H} />
      <path d="M22 56h23a11.5 11.5 0 0 1-23 0zM68 56h24a12 12 0 0 1-24 0zM115 56h23a11.5 11.5 0 0 1-23 0z" fill={H} />
      <path d="M45 56h23a11.5 11.5 0 0 1-23 0zM92 56h23a11.5 11.5 0 0 1-23 0z" fill={INK} />
      <circle cx="58" cy="82" r="3.5" fill={NAVY} className="animate-blink" />
      <circle cx="78" cy="82" r="3.5" fill={NAVY} className="animate-blink" />
      <path d="M61 92q7 6 14 0" fill="none" stroke={NAVY} strokeWidth="3.5" strokeLinecap="round" />
      <rect x="95" y="76" width="18" height="29" rx="4" fill={NAVY} />
      <circle cx="134" cy="24" r="5" fill={INK} className="animate-twinkle" />
      <circle cx="24" cy="22" r="4" fill={H} className="animate-twinkle [animation-delay:700ms]" />
    </>
  ),
  delivery: (
    <>
      <path d="M14 104h132" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeDasharray="12 8" className="animate-dash" />
      <g className="animate-bob">
        <rect x="34" y="46" width="58" height="42" rx="8" fill={H} />
        <path d="M58 46h12v16l-6-5-6 5z" fill="#fff" />
        <path d="M94 58h18a8 8 0 0 1 7 4l9 14v12H94z" fill={NAVY} />
        <path d="M101 65h10l6 10h-16z" fill="#fff" />
      </g>
      <g>
        <circle cx="54" cy="92" r="10" fill={NAVY} />
        <circle cx="54" cy="92" r="4" fill="#fff" />
        <circle cx="110" cy="92" r="10" fill={INK} />
        <circle cx="110" cy="92" r="4" fill="#fff" />
      </g>
      <path d="M12 58h14M18 72h10" stroke={H} strokeWidth="4" strokeLinecap="round" className="animate-twinkle" />
    </>
  ),
  ai: (
    <>
      <g className="animate-spin-slow">
        <circle cx="80" cy="66" r="44" fill="none" stroke={H} strokeWidth="3" strokeDasharray="4 12" strokeLinecap="round" />
      </g>
      <g className="animate-bob">
        <rect x="52" y="42" width="56" height="48" rx="20" fill={NAVY} />
        <rect x="68" y="58" width="6" height="14" rx="3" fill="#fff" className="animate-blink" />
        <rect x="86" y="58" width="6" height="14" rx="3" fill="#fff" className="animate-blink" />
      </g>
      <path d="M124 22l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill={H} className="animate-twinkle" />
      <path d="M32 84l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={INK} className="animate-twinkle [animation-delay:900ms]" />
    </>
  ),
  settings: (
    <>
      <rect x="28" y="30" width="104" height="78" rx="14" fill="#fff" />
      <path d="M44 50h72M44 69h72M44 88h72" stroke="var(--h-soft)" strokeWidth="8" strokeLinecap="round" />
      <circle cx="60" cy="50" r="9" fill={H} className="animate-slide" />
      <circle cx="90" cy="69" r="9" fill={NAVY} className="animate-slide [animation-delay:500ms]" />
      <circle cx="70" cy="88" r="9" fill={INK} className="animate-slide [animation-delay:1s]" />
    </>
  ),
  connect: (
    <>
      <path d="M10 70h34M116 70h34" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeDasharray="10 10" className="animate-dash" />
      <g className="animate-slide">
        <path d="M44 50h12a20 20 0 0 1 0 40H44z" fill={H} />
        <path d="M74 62h10M74 78h10" stroke={NAVY} strokeWidth="6" strokeLinecap="round" />
      </g>
      <path d="M116 46h-10a24 24 0 0 0 0 48h10z" fill={NAVY} />
      <path d="M80 26v10M66 30l4 9M94 30l-4 9" stroke={H} strokeWidth="4" strokeLinecap="round" className="animate-twinkle" />
    </>
  ),
  writing: (
    <>
      <rect x="40" y="26" width="70" height="84" rx="12" fill="#fff" />
      <rect x="51" y="39" width="48" height="22" rx="6" fill={H} />
      <path d="M53 74h44M53 86h44M53 98h26" stroke="var(--h-soft)" strokeWidth="6" strokeLinecap="round" />
      <g className="animate-slide">
        <path d="m92 92 26-34 11 8-26 34-13 5z" fill={NAVY} />
        <path d="m118 58 5-6 11 8-5 6z" fill={INK} />
      </g>
    </>
  ),
  globe: (
    <>
      <circle cx="80" cy="66" r="38" fill={H} />
      <path d="M42 66h76M80 28c-22 22-22 54 0 76M80 28c22 22 22 54 0 76" fill="none" stroke="#fff" strokeWidth="4" />
      <g className="animate-spin-slow">
        <circle cx="80" cy="66" r="52" fill="none" stroke={INK} strokeWidth="2.5" strokeDasharray="3 9" strokeLinecap="round" />
        <circle cx="80" cy="14" r="7" fill={NAVY} />
      </g>
    </>
  ),
  count: (
    <>
      <rect x="44" y="28" width="64" height="80" rx="12" fill="#fff" />
      <rect x="62" y="21" width="28" height="14" rx="7" fill={NAVY} />
      {[50, 68, 86].map((y, i) => (
        <g key={y}>
          <path d={`M72 ${y}h24`} stroke="var(--h-soft)" strokeWidth="7" strokeLinecap="round" />
          <path d={`m54 ${y} 4 4 7-8`} fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="animate-pop" style={{ animationDelay: `${300 + i * 220}ms` }} />
        </g>
      ))}
      <g className="animate-float">
        <rect x="104" y="72" width="30" height="30" rx="7" fill={H} />
        <path d="M114 72h10v11l-5-4-5 4z" fill="#fff" />
      </g>
    </>
  ),
};

export function Scene({ name, className }: { name: SceneName; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 160 120" className={`art ${className ?? ""}`}>
      {scenes[name]}
    </svg>
  );
}

/** Auth-page mascot. Reacts to the form through the .buddy-* rules in globals.css. */
export function ShopBuddy({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 240 210" className={`art ${className ?? ""}`}>
      <ellipse cx="120" cy="198" rx="86" ry="8" fill="#000" opacity="0.22" />
      <g className="animate-bob">
        <rect x="42" y="70" width="156" height="126" rx="22" fill="#fff" />
        <rect x="60" y="100" width="120" height="58" rx="16" fill="#0b1b33" />
        <g className="buddy-eyes">
          <g className="animate-blink">
            <circle cx="96" cy="126" r="11" fill="#fff" />
            <circle cx="98" cy="128" r="5.5" fill="#0b1b33" />
            <circle cx="144" cy="126" r="11" fill="#fff" />
            <circle cx="146" cy="128" r="5.5" fill="#0b1b33" />
          </g>
          <path d="M112 145q8 6 16 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g className="buddy-shutter">
          <rect x="60" y="100" width="120" height="58" rx="12" fill="#ffb52e" />
          <path d="M62 114h116M62 128h116M62 142h116" stroke="#7d4e00" strokeOpacity="0.35" strokeWidth="3" />
        </g>
        <circle cx="70" cy="172" r="7" fill="#ff5f9e" opacity="0.55" />
        <circle cx="170" cy="172" r="7" fill="#ff5f9e" opacity="0.55" />
        <path d="M50 30h140l20 46H30z" fill="#14b8a6" />
        <path d="M78 30h28l-4 46H66zM134 30h28l12 46h-36z" fill="#fff" />
        <path d="M30 74h36a18 18 0 0 1-36 0zM102 74h36a18 18 0 0 1-36 0zM174 74h36a18 18 0 0 1-36 0z" fill="#0f8277" />
        <path d="M66 74h36a18 18 0 0 1-36 0zM138 74h36a18 18 0 0 1-36 0z" fill="#e3e6eb" />
      </g>
    </svg>
  );
}
