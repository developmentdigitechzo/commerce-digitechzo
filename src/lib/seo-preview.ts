/**
 * Google-style search result preview (pure). Display limits are approximations of how long results are
 * usually shown before being cut; search engines decide the real result. No ranking, volume or traffic
 * figures are produced anywhere.
 */
export const TITLE_DISPLAY_MAX = 60;
export const DESCRIPTION_DISPLAY_MAX = 160;
export const META_TITLE_MAX = 70;
export const META_DESCRIPTION_MAX = 170;

export interface SeoPreviewInput {
  title: string;
  description: string;
  /** Absolute or site-relative address of the page, shown as breadcrumbs under the title. */
  url: string;
  /** Used when title / description are empty. */
  fallbackTitle?: string;
  fallbackDescription?: string;
}

export interface SeoPreview {
  title: string;
  description: string;
  displayUrl: string;
  titleTruncated: boolean;
  descriptionTruncated: boolean;
  usedFallbackTitle: boolean;
  usedFallbackDescription: boolean;
  /** Plain-language notes for the merchant. */
  notes: string[];
}

export function truncateText(text: string, max: number): { text: string; truncated: boolean } {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return { text: t, truncated: false };
  const cut = t.slice(0, max - 1);
  const atWord = cut.replace(/\s+\S*$/, "");
  // Prefer a word boundary unless that throws away most of the text.
  const base = atWord.length >= max * 0.6 ? atWord : cut;
  return { text: `${base.trimEnd()}…`, truncated: true };
}

/** `https://shop.example.com/products/red-scarf` -> `shop.example.com › products › red-scarf` */
export function displayUrlOf(url: string): string {
  const raw = url.trim();
  if (!raw) return "";
  try {
    const u = new URL(raw, "https://placeholder.invalid");
    const host = u.hostname === "placeholder.invalid" && !/^[a-z][a-z0-9+.-]*:/i.test(raw) ? "" : u.host;
    const parts = u.pathname.split("/").filter(Boolean).map((s) => safeDecode(s));
    return [host, ...parts].filter(Boolean).join(" › ");
  } catch {
    return raw;
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function buildSeoPreview(input: SeoPreviewInput): SeoPreview {
  const rawTitle = input.title.trim();
  const rawDesc = input.description.trim();
  const usedFallbackTitle = rawTitle === "";
  const usedFallbackDescription = rawDesc === "";
  const t = truncateText(usedFallbackTitle ? input.fallbackTitle ?? "" : rawTitle, TITLE_DISPLAY_MAX);
  const d = truncateText(usedFallbackDescription ? input.fallbackDescription ?? "" : rawDesc, DESCRIPTION_DISPLAY_MAX);
  const notes: string[] = [];
  if (usedFallbackTitle) notes.push("No page title set: the automatic title is shown.");
  if (usedFallbackDescription) notes.push(d.text ? "No description set: the automatic description is shown." : "No description set: search engines will pick text from the page.");
  if (t.truncated) notes.push(`This title is longer than about ${TITLE_DISPLAY_MAX} characters and may be cut off in search results.`);
  if (d.truncated) notes.push(`This description is longer than about ${DESCRIPTION_DISPLAY_MAX} characters and may be cut off in search results.`);
  return {
    title: t.text,
    description: d.text,
    displayUrl: displayUrlOf(input.url),
    titleTruncated: t.truncated,
    descriptionTruncated: d.truncated,
    usedFallbackTitle,
    usedFallbackDescription,
    notes,
  };
}
