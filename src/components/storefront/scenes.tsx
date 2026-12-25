/** Small moving illustrations for the storefront, drawn from the store's own theme colours. Decorative only. */
import type { ReactNode } from "react";
import { RAW } from "./product-art";

const P = "var(--sf-primary)";
const ON = "var(--sf-on-primary)";
const A = "var(--sf-accent)";
const TX = "var(--sf-text)";
const BG = "var(--sf-bg)";
const S = "var(--sf-surface)";
const soft = "color-mix(in oklab, var(--sf-accent) 38%, var(--sf-bg))";
const deep = "color-mix(in oklab, var(--sf-primary) 78%, black)";
const sib = "oklch(from var(--sf-accent) l c calc(h + 60))";

const Svg = ({ box, className, children }: { box: string; className?: string; children: ReactNode }) => (
  <svg aria-hidden="true" focusable="false" viewBox={box} fill={A} className={`art ${className ?? ""}`}>
    {children}
  </svg>
);

/** The shopping bag with a face. 120 x 132, drawn at the origin. `shy` adds eyelids that close while a password is typed. */
function Bag({ shy, sad }: { shy?: boolean; sad?: boolean }) {
  return (
    <g>
      <path d="M40 40V26a20 20 0 0 1 40 0v14" fill="none" stroke={deep} strokeWidth="7" strokeLinecap="round" />
      <path d="M14 38h92l10 80a12 12 0 0 1-12 13H16a12 12 0 0 1-12-13z" fill={P} />
      <path d="M14 38h92l2 14H12z" fill={deep} />
      <circle cx="40" cy="45" r="3.5" fill={A} />
      <circle cx="80" cy="45" r="3.5" fill={A} />
      <g className="buddy-eyes">
        <g className="animate-blink">
          <circle cx="42" cy="82" r="10" fill={ON} />
          <circle cx="78" cy="82" r="10" fill={ON} />
          <circle cx="44" cy={sad ? 85 : 84} r="5" fill={deep} />
          <circle cx="80" cy={sad ? 85 : 84} r="5" fill={deep} />
        </g>
        <path d={sad ? "M52 106q8-6 16 0" : "M50 101q10 10 20 0"} fill="none" stroke={ON} strokeWidth="4" strokeLinecap="round" />
      </g>
      {shy && (
        <g className="buddy-shutter">
          <path d="M29 70h26v12a13 13 0 0 1-26 0zM65 70h26v12a13 13 0 0 1-26 0z" fill={P} />
          <path d="M33 86q9 7 18 0M69 86q9 7 18 0" fill="none" stroke={ON} strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
      <ellipse cx="26" cy="99" rx="7" ry="4.5" fill={A} opacity="0.8" />
      <ellipse cx="94" cy="99" rx="7" ry="4.5" fill={A} opacity="0.8" />
    </g>
  );
}

const Parcel = ({ x, y, s = 1, fill = A }: { x: number; y: number; s?: number; fill?: string }) => (
  <g className={RAW} transform={`translate(${x} ${y}) scale(${s})`}>
    <rect width="38" height="36" rx="7" fill={fill} />
    <path d="M14 0h10v15l-5-4-5 4z" fill={BG} />
  </g>
);

const Spark = ({ x, y, s = 1, delay = 0 }: { x: number; y: number; s?: number; delay?: number }) => (
  <g className={RAW} transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M10 0l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={A} className="animate-twinkle" style={{ animationDelay: `${delay}ms` }} />
  </g>
);

/** Home hero: a stage of arches with the bag in front and goods hopping out of it. */
export function HeroScene({ className }: { className?: string }) {
  return (
    <Svg box="0 0 300 300" className={className}>
      <path d="M38 300V150a112 112 0 0 1 224 0v150z" fill={soft} />
      <path d="M70 300V156a80 80 0 0 1 160 0v144z" fill={S} />
      <g className="animate-spin-slow">
        <circle cx="150" cy="150" r="126" fill="none" stroke={P} strokeOpacity="0.4" strokeWidth="2.5" strokeDasharray="2 13" strokeLinecap="round" />
        <circle cx="150" cy="24" r="8" fill={A} />
        <circle cx="276" cy="150" r="5" fill={P} />
      </g>
      <g className="animate-float">
        <circle cx="112" cy="100" r="23" fill={sib} />
        <path d="M112 77a23 23 0 0 1 0 46 30 30 0 0 0 0-46z" fill={BG} opacity="0.45" />
      </g>
      <g className="animate-float [animation-delay:-1.7s]">
        <Parcel x={144} y={60} s={1.15} />
      </g>
      <g className="animate-float [animation-delay:-3.2s]">
        <path d="M208 134q-6-36 22-52 16 32-8 54z" fill={P} />
        <path d="M212 132q4-24 15-40" stroke={BG} strokeOpacity="0.5" strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
      <ellipse cx="150" cy="286" rx="88" ry="9" fill={TX} opacity="0.13" />
      <g className={RAW} transform="translate(84 134) scale(1.12)">
        <g className="animate-bob">
          <Bag />
        </g>
      </g>
      <Spark x={36} y={70} s={1.1} />
      <Spark x={246} y={210} s={0.8} delay={900} />
      <Spark x={30} y={216} s={0.7} delay={1500} />
    </Svg>
  );
}

/** Sign-in stage. Lives inside `.auth-stage`, so the bag watches the field and shuts its eyes for the password. */
export function ShyBag({ className }: { className?: string }) {
  return (
    <Svg box="0 0 200 170" className={className}>
      <circle cx="100" cy="92" r="72" fill={soft} />
      <g className="animate-spin-slow">
        <circle cx="100" cy="92" r="80" fill="none" stroke={A} strokeWidth="2.5" strokeDasharray="2 11" strokeLinecap="round" />
      </g>
      <g className="animate-float [animation-delay:-2s]">
        <Parcel x={14} y={48} s={0.75} fill={sib} />
      </g>
      <g className="animate-float">
        <Parcel x={158} y={26} s={0.7} />
      </g>
      <ellipse cx="100" cy="163" rx="54" ry="5" fill={TX} opacity="0.14" />
      <g className={RAW} transform="translate(42 28)">
        <g className="animate-bob">
          <Bag shy />
        </g>
      </g>
      <Spark x={20} y={112} s={0.8} delay={600} />
      <Spark x={166} y={96} s={0.9} />
    </Svg>
  );
}

export type SceneKind = "cart" | "wishlist" | "search" | "orders" | "soon" | "address" | "blog" | "sleeping";

/** Empty states: one idea each, one looping movement. */
export function EmptyScene({ kind, className }: { kind: SceneKind; className?: string }) {
  return (
    <Svg box="0 0 200 140" className={className ?? "mx-auto h-36 w-52"}>
      <ellipse cx="100" cy="74" rx="86" ry="58" fill={soft} />
      <ellipse cx="100" cy="130" rx="56" ry="5" fill={TX} opacity="0.13" />
      {kind === "cart" && (
        <>
          <path d="M22 96q16-52 46-34t28 -26" fill="none" stroke={P} strokeOpacity="0.45" strokeWidth="3" strokeDasharray="4 8" strokeLinecap="round" className="animate-dash" />
          <g className={RAW} transform="translate(70 46) scale(.62)">
            <Bag sad />
          </g>
          <g className="animate-float">
            <Parcel x={92} y={6} s={0.85} />
          </g>
        </>
      )}
      {kind === "wishlist" && (
        <>
          <path d="M100 98q-10 14 0 32" fill="none" stroke={P} strokeWidth="3" strokeLinecap="round" />
          <g className="animate-float">
            <path d="M100 98C58 74 60 36 82 32c10-2 16 6 18 12 2-6 8-14 18-12 22 4 24 42-18 66z" fill={P} />
            <path d="M75 48q3-8 10-8" fill="none" stroke={ON} strokeWidth="4" strokeLinecap="round" />
          </g>
          <g className="animate-float [animation-delay:-2.4s]">
            <path d="M152 66c-15-9-14-22-6-24 4 0 5 2 6 5 1-3 2-5 6-5 8 2 9 15-6 24z" fill={A} />
          </g>
        </>
      )}
      {kind === "search" && (
        <>
          <Parcel x={36} y={82} s={1.1} fill={S} />
          <Parcel x={124} y={82} s={1.1} fill={sib} />
          <Parcel x={80} y={82} s={1.1} />
          <g className="animate-slide">
            <circle cx="92" cy="62" r="26" fill={BG} fillOpacity="0.75" stroke={P} strokeWidth="8" />
            <path d="m112 82 20 20" stroke={P} strokeWidth="11" strokeLinecap="round" />
            <circle cx="84" cy="60" r="4" fill={P} className="animate-blink" />
            <circle cx="100" cy="60" r="4" fill={P} className="animate-blink" />
          </g>
        </>
      )}
      {kind === "orders" && (
        <>
          <path d="M16 126h168" stroke={P} strokeOpacity="0.5" strokeWidth="4" strokeDasharray="12 8" strokeLinecap="round" className="animate-dash" />
          <Van x={56} y={64} />
        </>
      )}
      {kind === "soon" && (
        <>
          <rect x="46" y="72" width="108" height="56" rx="10" fill={P} />
          <path d="M46 84h108" stroke={deep} strokeWidth="6" />
          <path d="M40 72l14-20h92l14 20z" fill={A} />
          <g className="animate-bob">
            <circle cx="80" cy="42" r="13" fill={sib} />
            <path d="M104 48V26a10 10 0 0 1 20 0v22z" fill={P} />
          </g>
          <circle cx="86" cy="104" r="4" fill={ON} className="animate-blink" />
          <circle cx="114" cy="104" r="4" fill={ON} className="animate-blink" />
          <path d="M93 112q7 6 14 0" fill="none" stroke={ON} strokeWidth="3.5" strokeLinecap="round" />
        </>
      )}
      {kind === "address" && (
        <>
          <path d="M40 112l40-16 40 16 40-16v26l-40 12-40-12-40 12z" fill={S} stroke={P} strokeOpacity="0.35" strokeWidth="2.5" strokeLinejoin="round" />
          <g className="animate-bob">
            <path d="M100 108c-22-26-32-38-32-54a32 32 0 0 1 64 0c0 16-10 28-32 54z" fill={P} />
            <circle cx="100" cy="54" r="13" fill={A} />
          </g>
        </>
      )}
      {kind === "blog" && (
        <>
          <rect x="62" y="24" width="72" height="96" rx="10" fill={BG} stroke={P} strokeOpacity="0.3" strokeWidth="2.5" />
          <rect x="73" y="36" width="50" height="26" rx="6" fill={A} />
          <path d="M75 76h46M75 90h46M75 104h26" stroke={P} strokeOpacity="0.35" strokeWidth="6" strokeLinecap="round" />
          <g className="animate-slide">
            <path d="m112 108 30-38 13 10-30 38-16 5z" fill={P} />
          </g>
        </>
      )}
      {kind === "sleeping" && (
        <>
          <rect x="50" y="52" width="100" height="76" rx="10" fill={P} />
          <path d="M52 30h96l16 26H36z" fill={A} />
          <path d="M36 56h26a13 13 0 0 1-26 0zM87 56h26a13 13 0 0 1-26 0zM138 56h26a13 13 0 0 1-26 0z" fill={A} />
          <path d="M62 56h25a13 13 0 0 1-25 0zM113 56h25a13 13 0 0 1-25 0z" fill={S} />
          <path d="M76 90q8 7 16 0M108 90q8 7 16 0" fill="none" stroke={ON} strokeWidth="4" strokeLinecap="round" />
          <circle cx="100" cy="106" r="4" fill={ON} className="animate-bob" />
          <path d="M156 26h12l-12 14h12M174 8h9l-9 11h9" fill="none" stroke={P} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="animate-float" />
        </>
      )}
      <Spark x={24} y={24} s={0.8} />
      <Spark x={164} y={98} s={0.65} delay={1000} />
    </Svg>
  );
}

function Van({ x, y }: { x: number; y: number }) {
  return (
    <g className={RAW} transform={`translate(${x} ${y})`}>
      <g className="animate-bob">
        <rect width="58" height="44" rx="8" fill={P} />
        <path d="M22 0h14v18l-7-6-7 6z" fill={A} />
        <path d="M60 12h18a8 8 0 0 1 7 4l9 14v14H60z" fill={A} />
        <path d="M67 19h10l6 10H67z" fill={BG} />
      </g>
      <circle cx="20" cy="48" r="10" fill={deep} />
      <circle cx="20" cy="48" r="4" fill={ON} />
      <circle cx="74" cy="48" r="10" fill={deep} />
      <circle cx="74" cy="48" r="4" fill={ON} />
    </g>
  );
}

export function VanMark({ className }: { className?: string }) {
  return (
    <Svg box="-4 -4 102 66" className={className}>
      <Van x={0} y={0} />
    </Svg>
  );
}

/** Celebration for an order that was really placed: a parcel with a tick, and a burst that plays once. */
export function PlacedMark({ className }: { className?: string }) {
  return (
    <Svg box="0 0 120 110" className={className}>
      {[0, 45, 90, 135, 180, 225, 270, 315].map((d, i) => (
        <g key={d} className={RAW} transform={`rotate(${d} 60 56)`}>
          <rect x="57" y="2" width="6" height="13" rx="3" fill={i % 2 ? P : A} className="animate-pop" style={{ animationDelay: `${260 + i * 40}ms` }} />
        </g>
      ))}
      <g className="animate-pop">
        <rect x="28" y="30" width="64" height="56" rx="12" fill={P} />
        <path d="M28 46h64" stroke={deep} strokeWidth="5" />
        <path d="m46 64 10 10 19-20" fill="none" stroke={ON} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </Svg>
  );
}
