/**
 * Brand knowledge profile: pure, client-safe helpers (no database, no server imports).
 * Validation, claim checking and the completeness score live here so the server module,
 * the merchant UI and tests all use one definition.
 */

export const BRAND_VOICES = ["friendly", "professional", "luxury", "playful", "simple"] as const;
export type BrandVoice = (typeof BRAND_VOICES)[number];

/** Content languages merchants can ask AI to write in. Codes are BCP-47 language subtags. */
export const CONTENT_LANGUAGES: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "ta", label: "Tamil" },
  { code: "hi", label: "Hindi" },
  { code: "te", label: "Telugu" },
  { code: "ml", label: "Malayalam" },
  { code: "kn", label: "Kannada" },
  { code: "mr", label: "Marathi" },
  { code: "bn", label: "Bengali" },
  { code: "gu", label: "Gujarati" },
  { code: "ur", label: "Urdu" },
  { code: "si", label: "Sinhala" },
  { code: "ms", label: "Malay" },
  { code: "id", label: "Indonesian" },
  { code: "ar", label: "Arabic" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
];
export const CONTENT_LANGUAGE_CODES = CONTENT_LANGUAGES.map((l) => l.code);

export const LIMITS = {
  brandName: 80,
  description: 1000,
  industry: 80,
  toneNote: 300,
  targetAudience: 500,
  marketingObjectives: 500,
  visualStyle: 300,
  promotionalPreferences: 300,
  logoNote: 300,
  colours: 6,
  claims: 30,
  claimMin: 2,
  claimMax: 120,
} as const;

/** Everything except tab (\t) and newline (\n)/carriage return (\r) is rejected in multi-line fields. */
export const CONTROL_ANY = /[\u0000-\u001f\u007f]/;
export const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const INVISIBLE = /[\u200B-\u200F\u2028-\u202F\u2060-\u206F\u00AD\uFEFF]/g;

/** True when the text looks like markup or a script URL. Plain "a < b" is fine. */
export function looksLikeHtml(text: string): boolean {
  return /<\/?[a-zA-Z!?][^<>]*>/.test(text) || /<\s*\/?\s*(script|iframe|style|object|embed)/i.test(text) || /javascript\s*:/i.test(text) || /\bon[a-z]{3,}\s*=/i.test(text) || /&#x?[0-9a-f]+;?/i.test(text);
}

export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
export function isHexColour(v: string): boolean {
  return HEX_COLOUR.test(v.trim());
}
/** Lower-cased #rrggbb or null when invalid. */
export function normalizeHexColour(v: string): string | null {
  const t = v.trim();
  return HEX_COLOUR.test(t) ? t.toLowerCase() : null;
}

/** Collapses whitespace and removes zero-width characters in a claim phrase. */
export function normalizeClaim(v: string): string {
  return v.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
}

export interface BrandProfileContent {
  brandName: string;
  description: string;
  industry: string | null;
  voice: BrandVoice | null;
  toneNote: string;
  targetAudience: string;
  contentLanguage: string;
  marketingObjectives: string;
  brandColours: string[];
  visualStyle: string;
  promotionalPreferences: string;
  approvedClaims: string[];
  prohibitedClaims: string[];
  regulatedCategory: boolean;
  logoNote: string;
}

export const emptyBrandContent = (): BrandProfileContent => ({
  brandName: "",
  description: "",
  industry: null,
  voice: null,
  toneNote: "",
  targetAudience: "",
  contentLanguage: "en",
  marketingObjectives: "",
  brandColours: [],
  visualStyle: "",
  promotionalPreferences: "",
  approvedClaims: [],
  prohibitedClaims: [],
  regulatedCategory: false,
  logoNote: "",
});

export const BRAND_FIELD_KEYS = Object.keys(emptyBrandContent()) as (keyof BrandProfileContent)[];

/* ---------------------------------------------------------- completeness */

export interface BrandCompleteness {
  percent: number;
  filled: number;
  total: number;
  /** Plain-language names of the fields still empty. */
  missing: string[];
}

const COMPLETENESS_FIELDS: { key: keyof BrandProfileContent; label: string; filled: (p: BrandProfileContent) => boolean }[] = [
  { key: "brandName", label: "Brand name", filled: (p) => p.brandName.trim().length > 0 },
  { key: "description", label: "What your business sells", filled: (p) => p.description.trim().length > 0 },
  { key: "industry", label: "Industry", filled: (p) => !!p.industry && p.industry.trim().length > 0 },
  { key: "voice", label: "Brand voice", filled: (p) => p.voice !== null },
  { key: "targetAudience", label: "Who your customers are", filled: (p) => p.targetAudience.trim().length > 0 },
  { key: "marketingObjectives", label: "Marketing goals", filled: (p) => p.marketingObjectives.trim().length > 0 },
  { key: "brandColours", label: "Brand colours", filled: (p) => p.brandColours.length > 0 },
  { key: "visualStyle", label: "Visual style", filled: (p) => p.visualStyle.trim().length > 0 },
  { key: "approvedClaims", label: "Claims you are happy to make", filled: (p) => p.approvedClaims.length > 0 },
];

/** Counts filled fields only. No weighting, no estimates. */
export function brandProfileCompleteness(profile: BrandProfileContent): BrandCompleteness {
  const missing = COMPLETENESS_FIELDS.filter((f) => !f.filled(profile)).map((f) => f.label);
  const total = COMPLETENESS_FIELDS.length;
  const filled = total - missing.length;
  return { percent: Math.round((filled / total) * 100), filled, total, missing };
}

/* ---------------------------------------------------------- claim check */

export interface ClaimHit {
  phrase: string;
  count: number;
}
export interface ClaimCheckResult {
  /** Prohibited phrases found in the text. */
  prohibitedHits: ClaimHit[];
  /** True when a person must review before publishing. Always true for regulated categories. */
  requiresHumanReview: boolean;
  /** Plain-language reasons, ready to show to the merchant. */
  reasons: string[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const prep = (s: string) => s.normalize("NFKC").replace(INVISIBLE, "");

/**
 * Flags prohibited-claim phrases in generated or written text (case-insensitive, whole phrase,
 * flexible whitespace). A phrase inside a longer word does not match ("cure" never matches "secure").
 * It only warns; it never rewrites text and never decides that text is safe.
 */
export function checkTextAgainstClaims(
  text: string,
  profile: Pick<BrandProfileContent, "prohibitedClaims" | "regulatedCategory">,
): ClaimCheckResult {
  const haystack = prep(text);
  const hits: ClaimHit[] = [];
  for (const raw of profile.prohibitedClaims) {
    const phrase = normalizeClaim(prep(raw));
    if (!phrase) continue;
    const body = phrase.split(" ").map(escapeRe).join("\\s+");
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "giu");
    const count = haystack.match(re)?.length ?? 0;
    if (count > 0) hits.push({ phrase: raw, count });
  }
  const reasons: string[] = [];
  if (hits.length) reasons.push(`Contains phrases you marked as not allowed: ${hits.map((h) => `"${h.phrase}"`).join(", ")}.`);
  if (profile.regulatedCategory) reasons.push("Your store sells a regulated category (for example health products), so a person must review this text before it is published.");
  return { prohibitedHits: hits, requiresHumanReview: profile.regulatedCategory || hits.length > 0, reasons };
}
