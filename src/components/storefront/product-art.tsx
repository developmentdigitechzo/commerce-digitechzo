/**
 * Generative cut-paper artwork for anything without a photo (products, categories, blog posts). The shape family,
 * colours and turns come from the name, so one product always gets the same picture and neighbours differ.
 * Every colour derives from the store's --sf-* tokens. Original geometry, never a fake photo, always decorative.
 */
import type { CSSProperties, ReactNode } from "react";

const mix = (a: string, pct: number, b: string) => `color-mix(in oklab, ${a} ${pct}%, ${b})`;
/** A sibling of the accent: same strength, turned around the colour wheel. */
const turn = (deg: number) => `oklch(from var(--sf-accent) l c calc(h + ${deg}))`;
const P = "var(--sf-primary)";
const A = "var(--sf-accent)";
const T = "var(--sf-accent-text)";
const BG = "var(--sf-bg)";

/** FNV-1a, then a small LCG: stable between server and browser. */
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  h = (h ^ (h >>> 15)) >>> 0;
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

const TINTS = [mix(A, 30, BG), mix(P, 16, BG), mix(turn(70), 32, BG), mix(T, 20, BG), mix(turn(-60), 32, BG), mix(A, 48, BG)];
const SETS: [string, string, string, string][] = [
  [P, A, turn(60), BG],
  [A, P, BG, turn(-50)],
  [turn(60), P, A, BG],
  [T, A, BG, turn(-60)],
  [P, turn(-60), A, BG],
];

/** `.art *` turns shapes around their own centre (for motion); SVG transform attributes need the plain origin. */
export const RAW = "origin-top-left [transform-box:view-box]";

type Draw = (c: [string, string, string, string], r: () => number) => ReactNode;
/** The moving part of each picture: it turns or grows a little while the card is hovered or pressed. */
const live = "transition-transform duration-500 ease-spring group-hover:scale-110 group-hover:rotate-6 group-active:scale-90 motion-reduce:transform-none";

const FAMILIES: Draw[] = [
  // doorway and sun
  ([a, b, c, d], r) => (
    <>
      <circle cx={r() > 0.5 ? 96 : 24} cy="30" r="13" fill={b} className={live} />
      <path d="M22 130V66a38 38 0 0 1 76 0v64z" fill={a} />
      <path d="M34 130V67a26 26 0 0 1 52 0v63z" fill={c} />
      <path d="M46 130V68a14 14 0 0 1 28 0v62z" fill={d} />
      <path d="M0 116q30-16 60 0t60 0v30H0z" fill={b} />
    </>
  ),
  // quilt
  (c, r) => (
    <>
      {Array.from({ length: 9 }, (_, i) => {
        const x = (i % 3) * 40;
        const y = Math.floor(i / 3) * 40;
        const k = Math.floor(r() * 4);
        const fill = c[(i + k) % 4]!;
        const turnBy = Math.floor(r() * 4) * 90;
        return (
          <g key={i} className={RAW} transform={`rotate(${turnBy} ${x + 20} ${y + 20})`}>
            {k === 0 && <path d={`M${x} ${y}h40a40 40 0 0 1-40 40z`} fill={fill} />}
            {k === 1 && <path d={`M${x} ${y}a40 40 0 0 1 40 40 40 40 0 0 1-40-40z`} fill={fill} />}
            {k === 2 && <circle cx={x + 20} cy={y + 20} r="15" fill={fill} className={live} />}
            {k === 3 && <path d={`M${x} ${y + 20}a20 20 0 0 1 40 0zM${x} ${y + 40}a20 20 0 0 1 40 0z`} fill={fill} />}
          </g>
        );
      })}
    </>
  ),
  // flower
  ([a, b, c, d], r) => {
    const n = 6 + Math.floor(r() * 3) * 2;
    return (
      <>
        <path d="M60 60q8 44 0 84" fill="none" stroke={b} strokeWidth="6" strokeLinecap="round" />
        <path d="M61 112q4-24 30-22-2 24-30 22zM61 124q-6-22-30-18 4 22 30 18z" fill={b} />
        <g className={live}>
          {Array.from({ length: n }, (_, i) => (
            <ellipse key={i} cx="60" cy="33" rx={n > 8 ? 9 : 13} ry="21" fill={i % 2 ? c : a} className={RAW} transform={`rotate(${(360 / n) * i} 60 56)`} />
          ))}
          <circle cx="60" cy="56" r="14" fill={d} />
          <circle cx="60" cy="56" r="6" fill={b} />
        </g>
      </>
    );
  },
  // sea and sun
  ([a, b, c, d], r) => {
    const x = 34 + r() * 52;
    return (
      <>
        <circle cx={x} cy="50" r="27" fill={b} className={live} />
        <circle cx={x} cy="50" r="17" fill={d} opacity="0.5" />
        <path d="M-10 74q17-14 35 0t35 0 35 0 35 0v80H-10z" fill={c} />
        <path d="M-28 90q17-14 35 0t35 0 35 0 35 0 35 0v64H-28z" fill={a} />
        <path d="M-10 108q17-14 35 0t35 0 35 0 35 0v50H-10z" fill={d} opacity="0.35" />
      </>
    );
  },
  // balancing blocks
  ([a, b, c, d], r) => {
    const flip = r() > 0.5 ? 1 : -1;
    return (
      <>
        <rect x="18" y="104" width="84" height="50" rx="8" fill={a} />
        <path d="M30 104a30 30 0 0 1 60 0z" fill={c} />
        <rect x="42" y="50" width="36" height="24" rx="7" fill={b} className={RAW} transform={`rotate(${flip * 7} 60 62)`} />
        <g className={live}>
          <circle cx={60 + flip * 4} cy="33" r="16" fill={a} />
          <path d={`M${60 + flip * 4} 17a16 16 0 0 1 0 32z`} fill={d} opacity="0.55" />
        </g>
        <circle cx={60 + flip * 40} cy="78" r="6" fill={b} />
        <circle cx={60 - flip * 42} cy="56" r="4" fill={a} />
      </>
    );
  },
  // orbits
  ([a, b, c, d], r) => {
    const s = Math.floor(r() * 360);
    return (
      <>
        <circle cx="60" cy="60" r="52" fill={d} opacity="0.55" />
        <circle cx="60" cy="60" r="52" fill="none" stroke={b} strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" />
        <circle cx="60" cy="60" r="36" fill={c} />
        <g className={live}>
          <circle cx="60" cy="60" r="21" fill={a} />
          <path d="M60 39a21 21 0 0 1 0 42 26 26 0 0 0 0-42z" fill={d} opacity="0.4" />
        </g>
        <g className={RAW} transform={`rotate(${s} 60 60)`}>
          <circle cx="60" cy="8" r="8" fill={b} />
          <circle cx="96" cy="60" r="5" fill={d} />
        </g>
      </>
    );
  },
  // branch
  ([a, b, c, d], r) => (
    <>
      <circle cx="60" cy="58" r="46" fill={d} opacity="0.6" />
      <g className={RAW} transform={`rotate(${r() * 24 - 12} 60 60)`}>
        <g className={live}>
        <path d="M60 6v134" stroke={b} strokeWidth="5" strokeLinecap="round" />
        {[24, 50, 76, 102].map((y, i) => (
          <g key={y} fill={i % 2 ? a : c}>
            <path d={`M60 ${y + 16}q4-26 38-26-2 28-38 26z`} />
            <path d={`M60 ${y + 16}q-4-26-38-26 2 28 38 26z`} fill={i % 2 ? c : a} />
          </g>
        ))}
        </g>
      </g>
    </>
  ),
  // fans
  ([a, b, c, d], r) => {
    const o = r() > 0.5 ? 1 : 0;
    return (
      <>
        {[0, 1, 2, 3, 4].map((row) =>
          [-1, 0, 1, 2, 3].map((col) => {
            const x = col * 40 + (row % 2 ? 20 : 0);
            const y = 24 + row * 24;
            const odd = (row + col + o) % 3;
            return (
              <g key={`${row}-${col}`}>
                <circle cx={x} cy={y + 14} r="20" fill={odd === 0 ? a : odd === 1 ? c : b} stroke={d} strokeWidth="2" />
                <circle cx={x} cy={y + 14} r="11" fill={d} opacity="0.45" />
                <circle cx={x} cy={y + 14} r="5" fill={odd === 0 ? b : a} />
              </g>
            );
          }),
        )}
      </>
    );
  },
];

export function ProductArt({ name, className, style }: { name: string; className?: string; style?: CSSProperties }) {
  const r = rng(name);
  const tint = TINTS[Math.floor(r() * TINTS.length)]!;
  const set = SETS[Math.floor(r() * SETS.length)]!;
  const draw = FAMILIES[Math.floor(r() * FAMILIES.length)]!;
  // `fill` on the root is the fallback when a browser cannot compute a derived colour.
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" fill={A} className={`art block ${className ?? "h-full w-full"}`} style={{ background: tint, ...style }}>
      {draw(set, r)}
    </svg>
  );
}
