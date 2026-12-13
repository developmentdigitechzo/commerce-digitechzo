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
  /** Two characters, except one Han/Hiragana/Katakana/Hangul character such as 癌 (see `claimLengthOk`). */
  claimMin: 2,
  claimMax: 120,
} as const;

/** Everything except tab (\t) and newline (\n)/carriage return (\r) is rejected in multi-line fields. */
export const CONTROL_ANY = /[\u0000-\u001f\u007f]/;
export const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
/** Zero-width and format characters: treated as a word break (a space), never silently joined or dropped. */
const ZERO_WIDTH_BREAKS = /[\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\u034F\uFE00-\uFE0F\u115F\u1160\u3164\uFFA0\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
/** Hyphens, dashes, minus and underscore between words count as a space ("miracle-cure" = "miracle cure"). */
const WORD_JOINERS = /[-_\u2010-\u2015\u2212]+/g;
/** Common Cyrillic and Greek letters that look like Latin ones, folded to Latin so "mirаcle" (Cyrillic а) cannot hide a phrase. Best effort, not complete. */
const HOMOGLYPHS: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ԛ": "q", "ԝ": "w", "һ": "h", "к": "k", "м": "m", "н": "h", "т": "t", "в": "b",
  "ο": "o", "α": "a", "ν": "v", "ρ": "p", "ι": "i", "κ": "k", "υ": "u", "χ": "x", "ε": "e", "τ": "t",
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join("")}]`, "gu");
const SOFT_HYPHEN = /\u00AD/g;

/** Known HTML event-handler attribute names. Ordinary words that start with "on" (online, onboarding) are not on this list. */
const EVENT_HANDLERS = [
  "onclick", "ondblclick", "onauxclick", "oncontextmenu", "onload", "onunload", "onbeforeunload", "onerror", "onabort",
  "onmouseover", "onmouseout", "onmousemove", "onmouseenter", "onmouseleave", "onmousedown", "onmouseup", "onwheel",
  "onfocus", "onfocusin", "onfocusout", "onblur", "onchange", "oninput", "oninvalid", "onselect", "onsubmit", "onreset", "onsearch",
  "onkeydown", "onkeyup", "onkeypress", "ontoggle", "onscroll", "onresize", "onhashchange", "onpopstate", "onpageshow", "onmessage", "onstorage",
  "onanimationstart", "onanimationend", "onanimationiteration", "ontransitionend", "ontransitionstart",
  "onpointerdown", "onpointerup", "onpointerover", "onpointerout", "onpointermove", "onpointerenter", "onpointerleave", "onpointercancel",
  "ontouchstart", "ontouchend", "ontouchmove", "ontouchcancel", "ondrag", "ondragstart", "ondragend", "ondragover", "ondragenter", "ondragleave", "ondrop",
  "oncopy", "oncut", "onpaste", "oncanplay", "onplay", "onplaying", "onpause", "onended", "onloadstart", "onloadeddata", "onloadedmetadata",
  "onprogress", "onbegin", "onend", "onrepeat", "onshow", "onformdata", "onslotchange",
];
const HANDLER_NAMES = EVENT_HANDLERS.join("|");
const HANDLER_QUOTED = new RegExp(`(?<![a-z0-9_-])(?:${HANDLER_NAMES})\\s*=\\s*["'\`]`, "i");
const HANDLER_ANY = new RegExp(`(?<![a-z0-9_-])(?:${HANDLER_NAMES})\\s*=`, "i");

/** True when the text looks like markup or a script URL. Plain "a < b" and "Shop online = easy" are fine. */
export function looksLikeHtml(text: string): boolean {
  return (
    /<\/?[a-zA-Z!?][^<>]*>/.test(text) ||
    /<\s*\/?\s*(script|iframe|style|object|embed)/i.test(text) ||
    /javascript\s*:/i.test(text) ||
    HANDLER_QUOTED.test(text) ||
    (text.includes("<") && HANDLER_ANY.test(text)) ||
    /&#x?[0-9a-f]+;?/i.test(text)
  );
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

/** Collapses whitespace in a claim phrase; zero-width characters become word breaks. */
export function normalizeClaim(v: string): string {
  return v.replace(SOFT_HYPHEN, "").replace(ZERO_WIDTH_BREAKS, " ").replace(/\s+/g, " ").trim();
}

/**
 * Comparison forms shared by the claim checker and the approved/prohibited conflict check.
 * Zero-width characters are a word break in the first form ("miracle<ZWSP>cure" = "miracle cure") and are
 * removed in the second ("guaran<ZWSP>teed" = "guaranteed"), so neither trick hides a phrase.
 */
export function foldVariants(s: string): [string, string] {
  const base = s.normalize("NFKC").replace(SOFT_HYPHEN, "");
  const fold = (t: string) => t.toLowerCase().replace(HOMOGLYPH_RE, (c) => HOMOGLYPHS[c]!).replace(WORD_JOINERS, " ").replace(/\s+/g, " ").trim();
  return [fold(base.replace(ZERO_WIDTH_BREAKS, " ")), fold(base.replace(ZERO_WIDTH_BREAKS, ""))];
}

/** Single comparison form (zero-width characters as spaces), used for de-duplication. */
export const foldForMatch = (s: string): string => foldVariants(s)[0];

/** Number of user-perceived characters (graphemes), not UTF-16 units. */
export function graphemeCount(s: string): number {
  let n = 0;
  for (const _ of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)) n++;
  return n;
}

/** Claims need 2+ characters; a single grapheme is allowed only for a Han, Hiragana, Katakana or Hangul character (e.g. 癌). */
export function claimLengthOk(v: string): boolean {
  const n = graphemeCount(v);
  if (n >= LIMITS.claimMin) return true;
  return n === 1 && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(v);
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
  /** True when the text was longer than `CLAIM_CHECK_MAX_CHARS` and only the start was checked. */
  truncated: boolean;
}

/** Defensive cap on the text a single check will scan. */
export const CLAIM_CHECK_MAX_CHARS = 200_000;
/** Shown next to the prohibited-phrases field: the checker is a helper, not a guarantee. */
export const CLAIM_CHECK_BEST_EFFORT_NOTE = "Matching is best effort and works better in some scripts than others. It is a warning, never a guarantee that text is safe.";

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
// Scripts with no spaces between words: a claim matches anywhere (no boundaries).
// Arabic, Persian, Urdu and Hebrew attach prefixes (و, ب, ل, ال, ו, ה, ב ...) to the word, so they match as a substring too.
const NO_BOUNDARY_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;
// Scripts where suffixes attach to the stem (Tamil "மருந்துக்கு"): a claim matches as the start of a word.
const PREFIX_SCRIPT =
  /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Hangul}\p{Script=Tibetan}]/u;

const charBefore = (s: string, i: number) => {
  if (i <= 0) return "";
  if (i >= 2 && (s.charCodeAt(i - 1) & 0xfc00) === 0xdc00 && (s.charCodeAt(i - 2) & 0xfc00) === 0xd800) return s.slice(i - 2, i);
  return s[i - 1]!;
};
const charAt = (s: string, i: number) => (i >= s.length ? "" : String.fromCodePoint(s.codePointAt(i)!));

/**
 * Counts non-overlapping whole-phrase occurrences of an already folded phrase in already folded text.
 * Linear scan with indexOf (no regular expression, so no backtracking). Boundary rules:
 * boundaries apply only at word-character edges of the phrase; Latin-like scripts need a whole word,
 * suffixing scripts (Tamil, Hindi, ...) need a word start, and unspaced scripts (Chinese, Thai, ...) need none.
 */
export function countPhraseOccurrences(foldedText: string, foldedPhrase: string): number {
  if (!foldedPhrase) return 0;
  const mode = NO_BOUNDARY_SCRIPT.test(foldedPhrase) ? "none" : PREFIX_SCRIPT.test(foldedPhrase) ? "prefix" : "word";
  if (mode === "none") {
    let c = 0;
    for (let i = foldedText.indexOf(foldedPhrase); i !== -1; i = foldedText.indexOf(foldedPhrase, i + foldedPhrase.length)) c++;
    return c;
  }
  const first = charAt(foldedPhrase, 0);
  const last = charBefore(foldedPhrase, foldedPhrase.length);
  const checkStart = WORD_CHAR.test(first);
  const checkEnd = mode === "word" && WORD_CHAR.test(last);
  let count = 0;
  let from = 0;
  for (;;) {
    const i = foldedText.indexOf(foldedPhrase, from);
    if (i === -1) return count;
    const end = i + foldedPhrase.length;
    const startOk = !checkStart || !WORD_CHAR.test(charBefore(foldedText, i));
    const endOk = !checkEnd || !WORD_CHAR.test(charAt(foldedText, end));
    if (startOk && endOk) {
      count++;
      from = end;
    } else from = i + 1;
  }
}

/**
 * Flags prohibited-claim phrases in generated or written text (case-insensitive, whole phrase,
 * whitespace, zero-width characters, hyphens and underscores count as one space; common Cyrillic/Greek lookalike
 * letters are read as Latin). "cure" never matches "secure". Matching is best effort for some scripts.
 * It only warns; it never rewrites text and never decides that text is safe.
 */
export function checkTextAgainstClaims(
  text: string,
  profile: Pick<BrandProfileContent, "prohibitedClaims" | "regulatedCategory">,
): ClaimCheckResult {
  const truncated = text.length > CLAIM_CHECK_MAX_CHARS;
  const haystacks = foldVariants(truncated ? text.slice(0, CLAIM_CHECK_MAX_CHARS) : text);
  const hits: ClaimHit[] = [];
  for (const raw of profile.prohibitedClaims) {
    const phrases = foldVariants(raw);
    if (!phrases[0]) continue;
    const count = Math.max(countPhraseOccurrences(haystacks[0], phrases[0]), countPhraseOccurrences(haystacks[1], phrases[1]));
    if (count > 0) hits.push({ phrase: raw, count });
  }
  const reasons: string[] = [];
  if (hits.length) reasons.push(`Contains phrases you marked as not allowed: ${hits.map((h) => `"${h.phrase}"`).join(", ")}.`);
  if (profile.regulatedCategory) reasons.push("Your store sells a regulated category (for example health products), so a person must review this text before it is published.");
  if (truncated) reasons.push(`The text is very long, so only the first ${CLAIM_CHECK_MAX_CHARS.toLocaleString("en-US")} characters were checked.`);
  return { prohibitedHits: hits, requiresHumanReview: profile.regulatedCategory || hits.length > 0 || truncated, reasons, truncated };
}
