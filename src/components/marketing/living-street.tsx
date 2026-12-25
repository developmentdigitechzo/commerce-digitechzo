"use client";

import { useEffect, useRef } from "react";
import css from "./marketing.module.css";

const NAVY = "#0b1b33";
const THREAD = "M150 262C230 262 236 96 400 96C500 96 470 214 545 214C620 214 610 120 720 120C830 120 820 206 895 206C975 206 940 92 1050 92C1200 92 1190 250 1290 250";

function Eyes({ x, y, gap, r = 11 }: { x: number; y: number; gap: number; r?: number }) {
  return (
    <g className={css.eyes}>
      <g className="animate-blink">
        <circle cx={x} cy={y} r={r} fill="#fff" />
        <circle cx={x} cy={y} r={r * 0.5} fill={NAVY} />
        <circle cx={x + gap} cy={y} r={r} fill="#fff" />
        <circle cx={x + gap} cy={y} r={r * 0.5} fill={NAVY} />
      </g>
    </g>
  );
}

function Person({ x, y, body, delay = "" }: { x: number; y: number; body: string; delay?: string }) {
  return (
    <g className={css.hop}>
      <g className={`animate-bob ${delay}`}>
        <path d={`M${x - 34} ${y}a34 44 0 0 1 68 0z`} fill={body} />
        <circle cx={x} cy={y - 58} r="23" fill="#ffe3cf" />
        <path d={`M${x - 23} ${y - 60}a23 23 0 0 1 46 0q-23 -14 -46 0z`} fill={NAVY} />
        <g className={css.eyes}>
          <circle cx={x - 8} cy={y - 55} r="3" fill={NAVY} />
          <circle cx={x + 8} cy={y - 55} r="3" fill={NAVY} />
        </g>
        <path d={`M${x - 7} ${y - 46}q7 6 14 0`} fill="none" stroke={NAVY} strokeWidth="3" strokeLinecap="round" />
      </g>
    </g>
  );
}

function Parcel({ x, y, s = 40, fill, tape = "#fff" }: { x: number; y: number; s?: number; fill: string; tape?: string }) {
  return (
    <>
      <rect x={x} y={y} width={s} height={s} rx={s / 5} fill={fill} />
      <path d={`M${x + s * 0.35} ${y}h${s * 0.3}v${s * 0.42}l-${s * 0.15}-${s * 0.12}-${s * 0.15} ${s * 0.12}z`} fill={tape} />
    </>
  );
}

/**
 * The home page hero: one street where a brand-new shop and an existing website hang on the same thread, orders
 * travel along it, the van crosses and customers wait. Decorative (aria-hidden, no text, no numbers). The only
 * script lets the characters look towards the pointer; the scene is complete without it.
 */
export function LivingStreet({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let frame = 0;
    const look = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const b = el.getBoundingClientRect();
        const unit = (v: number) => Math.max(-1, Math.min(1, v)).toFixed(2);
        el.style.setProperty("--ex", unit((e.clientX - (b.left + b.width / 2)) / (b.width / 2)));
        el.style.setProperty("--ey", unit((e.clientY - (b.top + b.height / 2)) / (b.height / 2)));
      });
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", look);
    };
  }, []);

  return (
    <svg ref={ref} aria-hidden="true" focusable="false" viewBox="0 0 1440 440" preserveAspectRatio="xMidYMax slice" className={`art ${className ?? ""}`}>
      {/* far hills */}
      <path d="M0 330Q180 220 380 320T760 310T1130 312T1440 300V440H0z" fill="#12284a" />
      <path d="M0 372Q240 312 500 366T980 362T1440 356V440H0z" fill="#1b3762" />

      {/* balloons carry parcels */}
      <g className="animate-float">
        <path d="M318 64v44" stroke="#fff" strokeOpacity="0.6" strokeWidth="2.5" />
        <ellipse cx="318" cy="38" rx="25" ry="29" fill="#ff5f9e" />
        <Parcel x={300} y={106} s={36} fill="#ffb52e" />
      </g>
      <g className="animate-float [animation-delay:1.7s]">
        <path d="M1148 58v42" stroke="#fff" strokeOpacity="0.6" strokeWidth="2.5" />
        <ellipse cx="1148" cy="32" rx="25" ry="29" fill="#3d9bff" />
        <Parcel x={1130} y={98} s={36} fill="#ff6a4d" />
      </g>
      {[
        [90, 70, "#ffb52e"],
        [470, 40, "#fff"],
        [612, 66, "#ff5f9e"],
        [846, 46, "#fff"],
        [976, 60, "#ffb52e"],
        [1330, 84, "#8a6bff"],
      ].map(([cx, cy, f], i) => (
        <circle key={i} cx={cx} cy={cy} r="5" fill={String(f)} className="animate-twinkle" style={{ animationDelay: `${i * 420}ms` }} />
      ))}

      {/* the thread */}
      <path d={THREAD} fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 14" />
      {["", "[animation-delay:-3s]", "[animation-delay:-6s]"].map((d, i) => (
        <path key={i} d={THREAD} pathLength={100} fill="none" stroke={["#ffb52e", "#14b8a6", "#ff5f9e"][i]} strokeWidth="9" strokeLinecap="round" className={`${css.pulse} ${d}`} />
      ))}

      {/* customers and the phone they order from */}
      <Person x={92} y={388} body="#8a6bff" delay="[animation-delay:300ms]" />
      <g className="animate-bob">
        <rect x="136" y="236" width="84" height="148" rx="18" fill="#fff" />
        <rect x="144" y="246" width="68" height="128" rx="11" fill="#ffe9f2" />
        <path d="M160 292h36l4 40a6 6 0 0 1-6 7h-32a6 6 0 0 1-6-7z" fill="#ff5f9e" />
        <path d="M168 298v-9a10 10 0 0 1 20 0v9" fill="none" stroke="#a81c5b" strokeWidth="4" strokeLinecap="round" />
        <rect x="156" y="352" width="44" height="12" rx="6" fill={NAVY} />
        <g className="animate-pop [animation-delay:700ms]">
          <circle cx="214" cy="246" r="19" fill="#1fb378" />
          <path d="m205 246 6 7 12-13" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </g>
      <Person x={282} y={392} body="#ffb52e" delay="[animation-delay:900ms]" />
      <path d="M306 356h28l4 34h-36z" fill="#ff6a4d" />
      <path d="M312 358v-6a8 8 0 0 1 16 0v6" fill="none" stroke="#a8321a" strokeWidth="3.5" />

      {/* new shop: still stacking its blocks */}
      <g className={css.hop}>
        <g className="animate-bob [animation-delay:500ms]">
          <Parcel x={520} y={166} s={40} fill="#ffb52e" />
        </g>
        <rect x="462" y="262" width="166" height="126" rx="16" fill="#fff" />
        <rect x="476" y="282" width="94" height="58" rx="14" fill={NAVY} />
        <Eyes x={504} y={307} gap={38} />
        <path d="M514 326q9 7 18 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        <rect x="582" y="296" width="34" height="92" rx="8" fill="#0f8277" />
        <circle cx="609" cy="344" r="3.5" fill="#fff" />
        <path d="M466 214h158l18 46H448z" fill="#ff6a4d" />
        <path d="M498 214h32l-6 46h-37zM562 214h32l11 46h-37z" fill="#fff" />
        <path d="M448 258h39a19.5 19.5 0 0 1-39 0zM526 258h40a20 20 0 0 1-40 0zM603 258h39a19.5 19.5 0 0 1-39 0z" fill="#e2492c" />
        <path d="M487 258h39a19.5 19.5 0 0 1-39 0zM566 258h37a18.5 18.5 0 0 1-37 0z" fill="#e3e6eb" />
      </g>

      {/* the hub: the two circles of the mark */}
      <g className="animate-spin-slow">
        <circle cx="720" cy="120" r="74" fill="none" stroke="#14b8a6" strokeWidth="3" strokeDasharray="3 15" strokeLinecap="round" />
      </g>
      <g className={css.hop}>
        <rect x="668" y="68" width="104" height="104" rx="32" fill="#070f1f" stroke="#fff" strokeOpacity="0.2" strokeWidth="2" />
        <circle cx="704" cy="120" r="19" fill="#14b8a6" />
        <circle cx="739" cy="120" r="17" fill="none" stroke="#fff" strokeWidth="8" />
      </g>
      <path d="M720 196v188" stroke="#fff" strokeOpacity="0.4" strokeWidth="3" strokeDasharray="2 12" strokeLinecap="round" className="animate-dash" />
      <g className="animate-bob">
        <Parcel x={676} y={344} s={44} fill="#ff5f9e" />
        <Parcel x={724} y={352} s={36} fill="#3d9bff" />
        <Parcel x={700} y={308} s={36} fill="#14b8a6" />
      </g>

      {/* existing website, plugged in as it is */}
      <g className={css.hop}>
        <path d="M838 384v-26M952 384v-26" stroke="#5233c4" strokeWidth="14" strokeLinecap="round" />
        <rect x="798" y="230" width="194" height="136" rx="20" fill="#8a6bff" />
        <path d="M798 262v-12a20 20 0 0 1 20-20h154a20 20 0 0 1 20 20v12z" fill="#fff" />
        <circle cx="818" cy="246" r="5" fill="#ff6a4d" />
        <circle cx="834" cy="246" r="5" fill="#ffb52e" />
        <circle cx="850" cy="246" r="5" fill="#1fb378" />
        <rect x="868" y="240" width="108" height="12" rx="6" fill="#e3e6eb" />
        <Eyes x={868} y={302} gap={54} r={14} />
        <path d="M882 330q13 10 26 0" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <path d="M884 206v14M906 206v14" stroke="#ffb52e" strokeWidth="6" strokeLinecap="round" />
        <rect x="874" y="216" width="42" height="16" rx="6" fill="#ffb52e" />
      </g>

      {/* home, where parcels arrive */}
      <g className={css.hop}>
        <path d="M1212 286 1300 212l88 74v102h-176z" fill="#1fb378" />
        <path d="M1196 292 1300 204l104 88" fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="1272" y="308" width="52" height="80" rx="12" fill={NAVY} />
        <circle cx="1312" cy="350" r="4" fill="#ffb52e" />
        <rect x="1232" y="306" width="28" height="28" rx="7" fill="#fff3d6" className="animate-twinkle" />
        <rect x="1338" y="306" width="28" height="28" rx="7" fill="#fff3d6" />
      </g>
      <Person x={1138} y={392} body="#ff5f9e" delay="[animation-delay:1200ms]" />
      <g className="animate-bob [animation-delay:800ms]">
        <Parcel x={1166} y={344} s={42} fill="#ffb52e" />
      </g>
      <g>
        <path d="M1052 390v-54" stroke="#0d6b46" strokeWidth="10" strokeLinecap="round" />
        <circle cx="1052" cy="312" r="36" fill="#1fb378" className="animate-bob" />
        <path d="M384 390v-46" stroke="#0d6b46" strokeWidth="10" strokeLinecap="round" />
        <circle cx="384" cy="322" r="32" fill="#14b8a6" className="animate-bob [animation-delay:600ms]" />
      </g>

      {/* road and van */}
      <rect x="-10" y="386" width="1460" height="60" fill="#070f1f" />
      <path d="M0 416h1440" stroke="#fff" strokeOpacity="0.45" strokeWidth="4" strokeDasharray="26 22" />
      <g className={css.drive}>
        <rect x="0" y="336" width="112" height="70" rx="12" fill="#ffb52e" />
        <path d="M44 336h22v30l-11-9-11 9z" fill="#fff" />
        <path d="M116 352h34a12 12 0 0 1 10 6l16 24v24h-60z" fill="#fff" />
        <path d="M126 362h20l12 20h-32z" fill={NAVY} />
        {[34, 140].map((x) => (
          <g key={x} className={css.wheel}>
            <circle cx={x} cy="408" r="15" fill={NAVY} stroke="#fff" strokeWidth="5" />
            <path d={`M${x} 400v16M${x - 8} 408h16`} stroke="#fff" strokeWidth="3" />
          </g>
        ))}
        <path d="M-20 360h-26M-20 380h-16" stroke="#fff" strokeOpacity="0.6" strokeWidth="5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
