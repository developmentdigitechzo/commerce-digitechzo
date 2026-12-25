/**
 * Storefront theme presets as code-defined token sets (no network fonts: system stacks only).
 * Inspired by the look-and-feel notes in docs/REFERENCE_ANALYSIS.md; colours are tokens, not copied assets.
 * Text/background pairs below were chosen for WCAG AA contrast (>= 4.5:1) for body text and buttons.
 */
export const THEME_PRESET_KEYS = ["classic", "plum-boutique", "heritage-rani", "fresh-basket", "terracotta-pop", "sea-breeze"] as const;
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
    blurb: "Ink on white with a warm amber spark. Works for any kind of store.",
    tokens: {
      bg: "#ffffff",
      surface: "#f5f5f2",
      text: "#161616",
      muted: "#5a5a55",
      primary: "#1d2733",
      onPrimary: "#ffffff",
      accent: "#f6b352",
      accentText: "#0f6b62",
      border: "#e3e3dc",
      announcementBg: "#1d2733",
      announcementText: "#ffffff",
      displayFont: SANS,
      bodyFont: SANS,
      radius: "16px",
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
      radius: "20px",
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
  "fresh-basket": {
    key: "fresh-basket",
    label: "Fresh basket",
    blurb: "Leaf green and peach, round and friendly. Good for food, plants and daily needs.",
    tokens: {
      bg: "#fcfdf9",
      surface: "#edf5e6",
      text: "#14261a",
      muted: "#47594c",
      primary: "#1b5e3a",
      onPrimary: "#ffffff",
      accent: "#ff9d6c",
      accentText: "#1f6a42",
      border: "#d8e5cd",
      announcementBg: "#1b5e3a",
      announcementText: "#ffffff",
      displayFont: SANS,
      bodyFont: SANS,
      radius: "20px",
    },
  },
  "terracotta-pop": {
    key: "terracotta-pop",
    label: "Terracotta pop",
    blurb: "Baked clay with a splash of teal. Warm, bold and playful.",
    tokens: {
      bg: "#fffbf8",
      surface: "#fdeee6",
      text: "#2c1610",
      muted: "#6a4a40",
      primary: "#9c3a1d",
      onPrimary: "#ffffff",
      accent: "#3fb8a8",
      accentText: "#8f3519",
      border: "#f1d9cd",
      announcementBg: "#2c1610",
      announcementText: "#fdeee6",
      displayFont: SANS,
      bodyFont: SANS,
      radius: "24px",
    },
  },
  "sea-breeze": {
    key: "sea-breeze",
    label: "Sea breeze",
    blurb: "Deep sea blue with shell pink. Calm and airy.",
    tokens: {
      bg: "#fafdff",
      surface: "#e8f3f8",
      text: "#0e2430",
      muted: "#43596a",
      primary: "#0c5673",
      onPrimary: "#ffffff",
      accent: "#ff9fa0",
      accentText: "#0c5673",
      border: "#d0e3ec",
      announcementBg: "#0e2430",
      announcementText: "#e8f3f8",
      displayFont: SERIF,
      bodyFont: SANS,
      radius: "14px",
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
