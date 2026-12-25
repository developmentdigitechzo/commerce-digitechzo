import type { ReactNode } from "react";

const NAVY = "#0b1b33";
type Door = "open" | "closed";

/** The shop itself. Lit window, open eyes and rolled-up shutter when shoppers can see it; shutter down and asleep when not. */
export function ShopFront({ state, className }: { state: Door; className?: string }) {
  const open = state === "open";
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 320 200" className={`art ${className ?? ""}`}>
      <circle cx="262" cy="42" r="19" fill={open ? "#ffb52e" : "#c9ced6"} className={open ? "animate-bob" : undefined} />
      {!open && <circle cx="254" cy="36" r="17" fill="var(--h-soft)" />}
      <ellipse cx="160" cy="190" rx="146" ry="8" fill={NAVY} opacity="0.1" />
      <g fill="#1fb378">
        <circle cx="36" cy="146" r="22" className="animate-bob" />
        <circle cx="288" cy="154" r="17" className="animate-bob" />
      </g>
      <path d="M36 190v-30M288 190v-24" stroke="#0d6b46" strokeWidth="7" strokeLinecap="round" />
      <rect x="72" y="76" width="176" height="114" rx="16" fill="#fff" />
      <rect x="90" y="100" width="96" height="58" rx="12" fill={open ? "#fff3d6" : NAVY} />
      <g className={open ? "animate-blink" : undefined}>
        {open ? (
          <>
            <circle cx="120" cy="125" r="7" fill={NAVY} />
            <circle cx="156" cy="125" r="7" fill={NAVY} />
          </>
        ) : (
          <path d="M112 128q8 6 16 0M148 128q8 6 16 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        )}
      </g>
      <path d={open ? "M128 140q10 8 20 0" : "M134 144h8"} fill="none" stroke={open ? NAVY : "#fff"} strokeWidth="4" strokeLinecap="round" />
      <rect x="202" y="106" width="32" height="84" rx="8" fill={open ? "#0f8277" : "#848c95"} />
      <circle cx="227" cy="150" r="3.5" fill="#fff" />
      <path d="M82 28h156l22 46H60z" fill="#14b8a6" />
      <path d="M108 28h32l-5 46H92zM180 28h32l16 46h-43z" fill="#fff" />
      <path d="M60 72h33a16.5 16.5 0 0 1-33 0zM127 72h33a16.5 16.5 0 0 1-33 0zM194 72h33a16.5 16.5 0 0 1-33 0z" fill="#0f8277" />
      <path d="M93 72h34a17 17 0 0 1-34 0zM160 72h34a17 17 0 0 1-34 0zM227 72h33a16.5 16.5 0 0 1-33 0z" fill="#e3e6eb" />
      {!open && (
        <g fill="var(--h-ink)" className="animate-float">
          <path d="M206 20h12l-12 12h12M224 6h8l-8 8h8" fill="none" stroke="var(--h-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

/** A browser window: the address of the thing inside is real text supplied by the page. */
export function BrowserFrame({ address, children, className }: { address: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[1.5rem] bg-white shadow-e4 ring-1 ring-navy-900/10 ${className ?? ""}`}>
      <div className="flex items-center gap-3 bg-navy-900 px-4 py-2.5">
        <span aria-hidden="true" className="flex shrink-0 gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff6a4d]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#ffb52e]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#1fb378]" />
        </span>
        <div className="min-w-0 flex-1 rounded-full bg-white px-3.5 py-1.5 text-[0.8125rem] font-medium text-navy-900">{address}</div>
      </div>
      {children}
    </div>
  );
}

export type LinkState = "connected" | "waiting" | "trouble" | "off";

/** The merchant's website and DigiTechzo joined by a cable. The plug is only pushed in when `state` is "connected". */
export function CableScene({ state, className }: { state: LinkState; className?: string }) {
  const on = state === "connected";
  const cable = { connected: "#14b8a6", waiting: "#ffb52e", trouble: "#ff6a4d", off: "#848c95" }[state];
  const asleep = state === "off";
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 640 220" className={`art ${className ?? ""}`}>
      <ellipse cx="110" cy="206" rx="92" ry="8" fill="#000" opacity="0.25" />
      <ellipse cx="530" cy="206" rx="92" ry="8" fill="#000" opacity="0.25" />
      {/* cable */}
      <path d="M196 128C240 176 262 128 290 128" fill="none" stroke={cable} strokeWidth="9" strokeLinecap="round" />
      <path d="M444 128C400 176 378 128 350 128" fill="none" stroke={cable} strokeWidth="9" strokeLinecap="round" />
      {on && (
        <path d="M196 128C240 176 262 128 320 128S400 176 444 128" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 18" className="animate-dash" />
      )}
      <g transform={on ? undefined : "translate(-14 0)"}>
        <rect x="272" y="106" width="44" height="44" rx="12" fill="#8a6bff" />
        <path d="M316 118h14M316 138h14" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      </g>
      <g transform={on ? undefined : "translate(18 0)"} className={state === "waiting" ? "animate-slide" : undefined}>
        <rect x="322" y="102" width="46" height="52" rx="14" fill={on ? "#14b8a6" : "#fff"} />
        {!on && <path d="M330 118h10M330 138h10" stroke={NAVY} strokeWidth="6" strokeLinecap="round" />}
      </g>
      {on && <path d="M320 88V70M296 92l-10-14M344 92l10-14" stroke="#ffb52e" strokeWidth="6" strokeLinecap="round" className="animate-twinkle" />}
      {state === "trouble" && <path d="m318 60-10 20h16l-8 18" fill="none" stroke="#ff6a4d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" className="animate-twinkle" />}
      {/* the website */}
      <g className={asleep ? undefined : "animate-bob"}>
        <rect x="24" y="56" width="172" height="138" rx="20" fill={asleep ? "#656d76" : "#8a6bff"} />
        <path d="M24 88V76a20 20 0 0 1 20-20h132a20 20 0 0 1 20 20v12z" fill="#fff" />
        <circle cx="44" cy="72" r="5" fill="#ff6a4d" />
        <circle cx="60" cy="72" r="5" fill="#ffb52e" />
        <circle cx="76" cy="72" r="5" fill="#1fb378" />
        <rect x="92" y="66" width="88" height="12" rx="6" fill="#e3e6eb" />
        {asleep ? (
          <path d="M72 132q10 8 20 0M128 132q10 8 20 0" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        ) : (
          <g className="animate-blink">
            <circle cx="82" cy="130" r="14" fill="#fff" />
            <circle cx="86" cy="131" r="7" fill={NAVY} />
            <circle cx="138" cy="130" r="14" fill="#fff" />
            <circle cx="142" cy="131" r="7" fill={NAVY} />
          </g>
        )}
        <path d={on ? "M96 160q14 12 28 0" : "M100 164h20"} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      </g>
      {/* DigiTechzo */}
      <g className={asleep ? undefined : "animate-bob [animation-delay:600ms]"}>
        <rect x="444" y="56" width="172" height="138" rx="34" fill={NAVY} stroke="#fff" strokeOpacity="0.25" strokeWidth="3" />
        <circle cx="506" cy="126" r="29" fill={asleep ? "#656d76" : "#14b8a6"} />
        <circle cx="560" cy="126" r="25" fill="none" stroke="#fff" strokeWidth="12" />
      </g>
    </svg>
  );
}

/** One face per brand voice. */
export function VoiceFace({ voice, className }: { voice: string; className?: string }) {
  const mouth: Record<string, ReactNode> = {
    friendly: <path d="M20 37q12 13 24 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />,
    professional: <path d="M23 41q9 4 18 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />,
    luxury: <path d="M26 41q8 4 14-3" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />,
    playful: (
      <>
        <path d="M19 36h26a13 13 0 0 1-26 0z" fill={NAVY} />
        <path d="M27 45q5-5 10 0-2 5-5 5t-5-5z" fill="#ff5f9e" />
      </>
    ),
    simple: <path d="M24 41h16" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />,
  };
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 64 64" className={`art ${className ?? ""}`}>
      <circle cx="32" cy="32" r="28" fill="var(--h)" />
      {voice === "luxury" ? (
        <path d="M17 28q5 4 10 0M37 28q5 4 10 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />
      ) : voice === "playful" ? (
        <>
          <circle cx="22" cy="26" r="4" fill={NAVY} />
          <path d="M37 27q5-5 10 0" fill="none" stroke={NAVY} strokeWidth="4" strokeLinecap="round" />
        </>
      ) : (
        <g className="animate-blink">
          <circle cx="22" cy="27" r="4" fill={NAVY} />
          <circle cx="42" cy="27" r="4" fill={NAVY} />
        </g>
      )}
      {voice === "professional" && <path d="M12 27h40M14 27a8 8 0 0 0 16 0M34 27a8 8 0 0 0 16 0" fill="none" stroke={NAVY} strokeWidth="2.5" />}
      {voice === "luxury" && <path d="m20 8 6 5 6-8 6 8 6-5-2 11H22z" fill="#ffb52e" />}
      {mouth[voice] ?? mouth.friendly}
    </svg>
  );
}
