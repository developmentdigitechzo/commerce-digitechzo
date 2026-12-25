import type { CSSProperties, ReactNode } from "react";

/** The colours a sketch needs. Theme presets and design palettes both satisfy it. */
export interface SketchTokens {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  border: string;
  announcementBg: string;
  announcementText: string;
}

/** For sketches that are not about a theme: the hue of the surrounding area. */
export const HUE_SKETCH: SketchTokens = {
  bg: "#ffffff",
  surface: "var(--h-soft)",
  text: "#0b1b33",
  muted: "#848c95",
  primary: "var(--h-ink)",
  onPrimary: "#ffffff",
  accent: "var(--h)",
  border: "#e3e6eb",
  announcementBg: "#0b1b33",
  announcementText: "#ffffff",
};

/* All sizes are in em, so a sketch scales with the font size of its container. */
const Bar = ({ w, h = 0.5, c, o = 1, className = "" }: { w: string; h?: number; c: string; o?: number; className?: string }) => (
  <span className={`block rounded-full ${className}`} style={{ width: w, height: `${h}em`, background: c, opacity: o }} />
);
const Btn = ({ t, invert }: { t: SketchTokens; invert?: boolean }) => (
  <span className="block" style={{ width: "4em", height: "1.4em", borderRadius: "0.45em", background: invert ? t.onPrimary : t.primary }} />
);

const goods = ["M10 11 15 8q5 4 10 0l5 3-3 6-3-1v15H16V16l-3 1z", "M12 14h16l2 17H10zM16 15v-3a4 4 0 0 1 8 0v3", "M8 21q6 2 9-3l9 7q5 1 6 5H8z", "M15 10h10v4l3 4v13H12V18l3-4z"];

/** A product tile with a small silhouette (no real product is implied). */
function Tile({ t, i = 0, h = "4.4em", price = true, className = "", style }: { t: SketchTokens; i?: number; h?: string; price?: boolean; className?: string; style?: CSSProperties }) {
  return (
    <span className={`block min-w-0 ${className}`} style={style}>
      <span className="flex items-center justify-center" style={{ height: h, background: t.surface, borderRadius: "0.5em" }}>
        <svg viewBox="0 0 40 40" style={{ height: "68%" }}>
          <path d={goods[i % goods.length]} fill={i % 2 ? t.primary : t.accent} stroke={i % 2 ? t.primary : t.accent} strokeWidth="1.5" strokeLinejoin="round" fillOpacity="0.85" />
        </svg>
      </span>
      {price && (
        <>
          <Bar w="80%" h={0.4} c={t.text} o={0.75} className="mt-[0.45em]" />
          <Bar w="45%" h={0.35} c={t.muted} o={0.7} className="mt-[0.35em]" />
        </>
      )}
    </span>
  );
}
const Box = ({ c, h, className = "", children }: { c: string; h: string; className?: string; children?: ReactNode }) => (
  <span className={`flex ${className}`} style={{ background: c, height: h, borderRadius: "0.55em" }}>
    {children}
  </span>
);

/** Wireframe of one home page section in one layout (ids from src/lib/design/sections.ts; unknown ids fall back to a grid). */
export function SectionWire({ type, variant, t }: { type: string; variant: string; t: SketchTokens }) {
  const heading = <Bar w="38%" h={0.65} c={t.text} className="mb-[0.7em]" />;
  const k = `${type}:${variant}`;
  switch (k) {
    case "hero:split":
      return (
        <span className="grid grid-cols-2 items-center gap-[0.9em]">
          <span className="grid gap-[0.5em]">
            <Bar w="95%" h={0.95} c={t.text} />
            <Bar w="65%" h={0.95} c={t.text} />
            <Bar w="80%" h={0.4} c={t.muted} />
            <Btn t={t} />
          </span>
          <Box c={t.accent} h="7em" className="items-center justify-center">
            <span style={{ fontSize: "3.4em", lineHeight: 1, color: t.bg, fontWeight: 700 }}>A</span>
          </Box>
        </span>
      );
    case "hero:fullbleed":
      return (
        <Box c={t.primary} h="7.6em" className="flex-col justify-center gap-[0.55em] px-[1.1em]">
          <Bar w="80%" h={1.1} c={t.onPrimary} />
          <Bar w="55%" h={1.1} c={t.onPrimary} />
          <Btn t={t} invert />
        </Box>
      );
    case "hero:statement":
      return (
        <span className="grid justify-items-center gap-[0.55em] py-[1em]">
          <Bar w="78%" h={1} c={t.text} />
          <Bar w="52%" h={1} c={t.text} />
          <Bar w="60%" h={0.4} c={t.muted} />
          <Btn t={t} />
        </span>
      );
    case "hero:trio":
      return (
        <span className="grid gap-[0.7em]">
          <Bar w="60%" h={1} c={t.text} />
          <span className="grid grid-cols-3 gap-[0.5em]">
            <Box c={t.accent} h="4.6em" />
            <Box c={t.primary} h="4.6em" />
            <Box c={t.surface} h="4.6em" />
          </span>
        </span>
      );
    case "hero:spotlight":
      return (
        <span className="grid grid-cols-[1.1fr_1fr] items-center gap-[0.9em]">
          <Tile t={t} i={1} h="7em" price={false} />
          <span className="grid gap-[0.5em]">
            <Bar w="90%" h={0.8} c={t.text} />
            <Bar w="40%" h={0.7} c={t.accent} />
            <Btn t={t} />
          </span>
        </span>
      );
    case "hero:offer":
      return (
        <Box c={t.primary} h="2.8em" className="items-center justify-between px-[0.9em]">
          <Bar w="50%" h={0.6} c={t.onPrimary} />
          <Btn t={t} invert />
        </Box>
      );
    case "category_nav:tiles":
    case "category_nav:with_counts":
      return (
        <span className="grid grid-cols-3 gap-[0.5em]">
          {[t.accent, t.surface, t.primary].map((c, i) => (
            <Box key={i} c={c} h="3.6em" className="items-end justify-between p-[0.5em]">
              <Bar w="55%" h={0.45} c={i === 1 ? t.text : t.bg} />
              {variant === "with_counts" && <span style={{ width: "0.9em", height: "0.9em", borderRadius: "9em", background: i === 1 ? t.text : t.bg }} />}
            </Box>
          ))}
        </span>
      );
    case "category_nav:circles":
      return (
        <span className="flex justify-between">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="grid justify-items-center gap-[0.4em]">
              <span style={{ width: "2.8em", height: "2.8em", borderRadius: "9em", background: [t.accent, t.primary, t.surface, t.accent][i] }} />
              <Bar w="2em" h={0.35} c={t.muted} />
            </span>
          ))}
        </span>
      );
    case "category_nav:text_list":
      return (
        <span className="grid gap-[0.55em]">
          {["60%", "45%", "52%"].map((w, i) => (
            <span key={i} className="flex items-center justify-between pb-[0.45em]" style={{ borderBottom: `1px solid ${t.border}` }}>
              <Bar w={w} h={0.5} c={t.text} />
              <Bar w="0.6em" h={0.5} c={t.accent} />
            </span>
          ))}
        </span>
      );
    case "promo_banner:band":
      return (
        <Box c={t.primary} h="4.4em" className="flex-col items-center justify-center gap-[0.5em]">
          <Bar w="55%" h={0.75} c={t.onPrimary} />
          <Btn t={t} invert />
        </Box>
      );
    case "promo_banner:card":
    case "promo_banner:outline":
      return (
        <span
          className={`flex items-center p-[0.9em] ${variant === "outline" ? "flex-col gap-[0.5em]" : "justify-between"}`}
          style={{ border: `2px solid ${variant === "outline" ? t.accent : t.border}`, borderRadius: "0.6em", background: variant === "outline" ? "transparent" : t.surface }}
        >
          <Bar w="50%" h={0.7} c={t.text} />
          <Btn t={t} />
        </span>
      );
    case "brand_story:split_quote":
      return (
        <span className="grid grid-cols-[1.2fr_1fr] gap-[0.9em]">
          <span className="grid gap-[0.45em]">
            <span style={{ fontSize: "2.4em", lineHeight: 0.6, height: "0.35em", color: t.accent, fontWeight: 700 }}>“</span>
            <Bar w="100%" h={0.85} c={t.text} />
            <Bar w="70%" h={0.85} c={t.text} />
          </span>
          <span className="grid content-center gap-[0.4em]">
            {["100%", "92%", "70%"].map((w) => (
              <Bar key={w} w={w} h={0.35} c={t.muted} />
            ))}
          </span>
        </span>
      );
    case "brand_story:text":
    case "brand_story:centered":
      return (
        <span className={`grid gap-[0.42em] ${variant === "centered" ? "justify-items-center px-[14%]" : "pr-[22%]"}`}>
          <Bar w="48%" h={0.75} c={t.text} className="mb-[0.2em]" />
          {["100%", "94%", "62%"].map((w) => (
            <Bar key={w} w={w} h={0.35} c={t.muted} />
          ))}
        </span>
      );
    case "trust:icons_row":
      return (
        <span className="grid grid-cols-3 gap-[0.5em]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="flex items-center gap-[0.4em]">
              <span className="flex shrink-0 items-center justify-center" style={{ width: "1.3em", height: "1.3em", borderRadius: "9em", background: t.accent }}>
                <svg viewBox="0 0 16 16" style={{ width: "0.8em" }}>
                  <path d="m3.5 8.5 3 3 6-7" fill="none" stroke={t.bg} strokeWidth="2.5" />
                </svg>
              </span>
              <Bar w="100%" h={0.4} c={t.text} o={0.7} />
            </span>
          ))}
        </span>
      );
    case "trust:text_only":
      return (
        <span className="grid gap-[0.5em]">
          {["70%", "58%", "64%"].map((w) => (
            <Bar key={w} w={w} h={0.42} c={t.text} o={0.7} />
          ))}
        </span>
      );
  }
  if (variant === "rail")
    return (
      <span className="block overflow-hidden">
        {heading}
        <span className="flex gap-[0.5em]">
          {[0, 1, 2, 3].map((i) => (
            <Tile key={i} t={t} i={i} className="shrink-0" style={{ width: "31%" }} />
          ))}
        </span>
      </span>
    );
  if (variant === "lookbook")
    return (
      <span className="block">
        {heading}
        <span className="grid grid-cols-[1.3fr_1fr] gap-[0.5em]">
          <Tile t={t} i={0} h="7.6em" price={false} />
          <span className="grid gap-[0.5em]">
            <Tile t={t} i={1} h="3.5em" price={false} />
            <Tile t={t} i={2} h="3.5em" price={false} />
          </span>
        </span>
      </span>
    );
  if (variant === "list" || variant === "ranked")
    return (
      <span className="block">
        {heading}
        <span className="grid gap-[0.45em]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="flex items-center gap-[0.6em]">
              {variant === "ranked" ? (
                <span style={{ fontSize: "1.3em", lineHeight: 1, fontWeight: 700, width: "0.8em", color: t.primary }}>{i + 1}</span>
              ) : (
                <span style={{ width: "1.7em", height: "1.7em", borderRadius: "0.35em", background: i % 2 ? t.primary : t.accent }} />
              )}
              <Bar w="50%" h={0.45} c={t.text} o={0.75} />
              <Bar w="18%" h={0.4} c={t.muted} className="ml-auto" />
            </span>
          ))}
        </span>
      </span>
    );
  return (
    <span className="block">
      {heading}
      <span className="grid grid-cols-3 gap-[0.5em]">
        {[0, 1, 2].map((i) => (
          <Tile key={i} t={t} i={i} className={variant === "staggered" && i === 1 ? "translate-y-[0.9em]" : ""} />
        ))}
      </span>
      {variant === "staggered" && <span className="block h-[0.9em]" />}
    </span>
  );
}

/**
 * A small sketch of a storefront drawn from colour tokens. Decorative (aria-hidden): the control or caption around
 * it names what it is. `sections` draws a home page in that exact order; `nav` prints real category names.
 */
export function MiniStore({
  t,
  name,
  font,
  nav,
  announcement = true,
  sections = [
    { key: "hero", variant: "split" },
    { key: "featured_products", variant: "grid" },
  ],
  size = "0.5rem",
  className,
}: {
  t: SketchTokens;
  name?: string;
  font?: string;
  nav?: string[];
  announcement?: boolean;
  sections?: { key: string; variant: string }[];
  size?: string;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={`block overflow-hidden text-left ${className ?? ""}`} style={{ background: t.bg, fontSize: size }}>
      {announcement && (
        <span className="flex items-center justify-center" style={{ background: t.announcementBg, height: "1.5em" }}>
          <Bar w="40%" h={0.35} c={t.announcementText} o={0.85} />
        </span>
      )}
      <span className="flex items-center justify-between px-[1.2em] py-[0.8em]" style={{ borderBottom: `1px solid ${t.border}` }}>
        {name ? (
          <span className="max-w-[60%] truncate" style={{ fontSize: "1.35em", lineHeight: 1.2, fontWeight: 700, color: t.text, fontFamily: font }}>
            {name}
          </span>
        ) : (
          <Bar w="28%" h={0.8} c={t.text} />
        )}
        <span className="flex gap-[0.5em]">
          <Bar w="0.9em" h={0.9} c={t.muted} o={0.6} />
          <Bar w="0.9em" h={0.9} c={t.primary} />
        </span>
      </span>
      {nav && nav.length > 0 && (
        <span className="flex gap-[0.5em] overflow-hidden px-[1.2em] pt-[0.8em]">
          {nav.map((n) => (
            <span key={n} className="shrink-0 whitespace-nowrap" style={{ fontSize: "1.15em", lineHeight: 1, padding: "0.45em 0.7em", borderRadius: "9em", background: t.surface, color: t.text, fontWeight: 600 }}>
              {n}
            </span>
          ))}
        </span>
      )}
      <span className="flex flex-col gap-[1.4em] px-[1.2em] py-[1.2em]">
        {sections.map((s) => (
          <span key={`${s.key}-${s.variant}`} className="block animate-pop">
            <SectionWire type={s.key} variant={s.variant} t={t} />
          </span>
        ))}
      </span>
    </span>
  );
}
