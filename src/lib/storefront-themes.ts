/**
 * Storefront theme presets as code-defined token sets (no network fonts: system stacks only).
 * Inspired by the look-and-feel notes in docs/REFERENCE_ANALYSIS.md; colours are tokens, not copied assets.
 * Text/background pairs below were chosen for WCAG AA contrast (>= 4.5:1) for body text and buttons.
 */
export const THEME_PRESET_KEYS = ["classic", "plum-boutique", "heritage-rani"] as const;
export type ThemePresetKey = (typeof THEME_PRESET_KEYS)[number];

export interface ThemeTokens {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
  /** Decorative accent (rules, tile tints). Not used for small text. */
  accent: string;
  /** Accent usable as text on `bg` (AA). */
  accentText: string;
  border: string;
  announcementBg: string;
  announcementText: string;
  displayFont: string;
  bodyFont: string;
  radius: string;
}

export interface ThemePreset {
  key: ThemePresetKey;
  label: string;
  blurb: string;
  tokens: ThemeTokens;
}

const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';

export const THEME_PRESETS: Record<ThemePresetKey, ThemePreset> = {
  classic: {
    key: "classic",
    label: "Classic",
    blurb: "Clean and neutral. Works for any kind of store.",
    tokens: {
      bg: "#ffffff",
      surface: "#f5f5f2",
      text: "#161616",
      muted: "#5a5a55",
      primary: "#1d2733",
      onPrimary: "#ffffff",
      accent: "#c9c9c0",
      accentText: "#0f6b62",
      border: "#e3e3dc",
      announcementBg: "#1d2733",
      announcementText: "#ffffff",
      displayFont: SANS,
      bodyFont: SANS,
      radius: "6px",
    },
  },
  "plum-boutique": {
    key: "plum-boutique",
    label: "Plum boutique",
    blurb: "Plum and blush with gold details and a serif display face.",
    tokens: {
      bg: "#fffafc",
      surface: "#fbeef4",
      text: "#2a1226",
      muted: "#6b4a63",
      primary: "#6b1d5c",
      onPrimary: "#ffffff",
      accent: "#c9a24a",
      accentText: "#7d5a06",
      border: "#efd9e5",
      announcementBg: "#4a1340",
      announcementText: "#fbeef4",
      displayFont: SERIF,
      bodyFont: SANS,
      radius: "2px",
    },
  },
  "heritage-rani": {
    key: "heritage-rani",
    label: "Heritage rani",
    blurb: "Wine-pink, gold and cream with a warm serif display face.",
    tokens: {
      bg: "#fdf8ee",
      surface: "#f6e9d3",
      text: "#3a1020",
      muted: "#6e4b4f",
      primary: "#8c1d40",
      onPrimary: "#ffffff",
      accent: "#b8912f",
      accentText: "#76590c",
      border: "#e9d8b9",
      announcementBg: "#5e1230",
      announcementText: "#fdf0d6",
      displayFont: SERIF,
      bodyFont: SANS,
      radius: "2px",
    },
  },
};

export function isThemePreset(v: unknown): v is ThemePresetKey {
  return typeof v === "string" && (THEME_PRESET_KEYS as readonly string[]).includes(v);
}

/** Inline CSS variables for the storefront root; consumed by the `sf-*` Tailwind theme colours in globals.css. */
export function themeStyleVars(preset: string): Record<string, string> {
  const t = THEME_PRESETS[isThemePreset(preset) ? preset : "classic"].tokens;
  return {
    "--sf-bg": t.bg,
    "--sf-surface": t.surface,
    "--sf-text": t.text,
    "--sf-muted": t.muted,
    "--sf-primary": t.primary,
    "--sf-on-primary": t.onPrimary,
    "--sf-accent": t.accent,
    "--sf-accent-text": t.accentText,
    "--sf-border": t.border,
    "--sf-ann-bg": t.announcementBg,
    "--sf-ann-text": t.announcementText,
    "--sf-display": t.displayFont,
    "--sf-body": t.bodyFont,
    "--sf-radius": t.radius,
  };
}

/* ------------------------------------------------------------ sections */

export const SECTION_KEYS = ["featured_categories", "product_grid", "about_teaser"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export interface SectionConfig {
  key: SectionKey;
  visible: boolean;
}

export const SECTION_LABELS: Record<SectionKey, { label: string; hint: string }> = {
  featured_categories: { label: "Categories", hint: "Links to categories that have products." },
  product_grid: { label: "Latest products", hint: "Your newest products." },
  about_teaser: { label: "About snippet", hint: "First paragraph of your About page, once it is published." },
};

export const DEFAULT_SECTIONS: SectionConfig[] = [
  { key: "featured_categories", visible: true },
  { key: "product_grid", visible: true },
  { key: "about_teaser", visible: true },
];
