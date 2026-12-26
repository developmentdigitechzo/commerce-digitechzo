/**
 * Product copy drafts: title, description, features, search title/description, image description,
 * suggested category and attribute questions.
 *
 * Two drafters, always labelled:
 * - "Template draft": deterministic, built ONLY from what the merchant typed. Cannot invent anything.
 * - "AI draft": a text model through the AI gateway (redaction, monthly cap, usage ledger), available only
 *   when the organization configured a text provider. Falls back to the template draft on any failure.
 *
 * Fact rules (both drafters): attribute values are ONLY the merchant's own entries. A missing attribute is
 * returned as a question, never filled in. Draft text is checked against the brand's prohibited claims and
 * against a list of risky claim words that do not appear in the merchant's facts or approved claims.
 * Everything is a draft: nothing is saved or published by this module.
 */
import { z } from "zod";
import { META_DESCRIPTION_MAX, META_TITLE_MAX } from "@/lib/seo-preview";
import { checkTextAgainstClaims, foldForMatch, type BrandProfileContent } from "@/lib/brand-profile";
import { tenantTextAdapter } from "@/server/ai/providers/http-text";
import { AiService } from "@/server/ai/service";
import { resolveTenantAiProvider } from "@/server/ai/tenant-provider";
import type { Db } from "@/server/db/factory";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { getBrandProfile } from "./brand-profile";
import { listCategories } from "./catalogue";
import { DomainError, isDomainError } from "./errors";
import { resolveIndustryAi, type CopyAttributeDef } from "./industry-ai";
import { getStore } from "./stores";
import { storeLineage } from "./studio";

export const COPY_FEATURE_KEY = "product.copy";
export const MAX_FACTS = 8;

const clean = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim());

export const copyFactsSchema = z.object({
  /** The merchant's own working name, e.g. "Blue block-print kurta". */
  name: clean(120),
  /** What it is in one or two words, e.g. "Kurta". */
  productType: clean(60).default(""),
  /** Facts in the merchant's words. */
  facts: z.array(clean(160)).max(MAX_FACTS).default([]),
  /** Attribute key -> value the merchant entered. */
  attributes: z.record(z.string().max(40), clean(120)).default({}),
  /** Unique per click: the same key is never charged twice. */
  requestId: z.string().min(8).max(100).regex(/^[A-Za-z0-9._:-]+$/).optional(),
});
export type CopyFacts = z.input<typeof copyFactsSchema>;
type Facts = z.output<typeof copyFactsSchema>;

export interface CopyAttributeDraft {
  key: string;
  label: string;
  /** Empty when the merchant has not said. Never guessed. */
  value: string;
  status: "confirmed" | "needs_answer";
  question: string;
  placeholder?: string;
  options?: string[];
}

export interface CopyDraft {
  source: "template" | "ai";
  /** Shown next to the draft. */
  label: "Template draft" | "AI draft";
  title: string;
  description: string;
  features: string[];
  metaTitle: string;
  metaDescription: string;
  altText: string;
  suggestedCategory: { id: string; name: string } | null;
  attributes: CopyAttributeDraft[];
  /** Things only the merchant can answer. */
  questions: string[];
  /** Claims to check before saving. Warnings, never guarantees. */
  warnings: string[];
  requiresHumanReview: boolean;
  /** Why an AI draft was not produced, when the merchant asked for one. */
  note: string | null;
}

export interface CopyContext {
  storeName: string;
  brand: Pick<BrandProfileContent, "brandName" | "voice" | "toneNote" | "targetAudience" | "contentLanguage" | "approvedClaims" | "prohibitedClaims" | "regulatedCategory">;
  attributeDefs: CopyAttributeDef[];
  copyRules: string[];
  categories: { id: string; name: string }[];
}

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
const sentence = (s: string) => {
  const t = s.trim().replace(/\s+/g, " ");
  if (!t) return "";
  const cap = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
};

export function attributeDrafts(defs: CopyAttributeDef[], values: Record<string, string>): CopyAttributeDraft[] {
  return defs.map((d) => {
    const value = (values[d.key] ?? "").trim();
    return { key: d.key, label: d.label, value, status: value ? "confirmed" : "needs_answer", question: d.question, placeholder: d.placeholder, options: d.options };
  });
}

function suggestCategory(facts: Facts, categories: CopyContext["categories"]) {
  const hay = ` ${foldForMatch(`${facts.name} ${facts.productType} ${facts.facts.join(" ")}`)} `;
  // Exact category name, or its singular ("Kurtas" matches "kurta"). A suggestion only: the merchant chooses.
  return (
    categories.find((c) => {
      const name = foldForMatch(c.name);
      return name.length > 2 && (hay.includes(` ${name} `) || (name.endsWith("s") && hay.includes(` ${name.slice(0, -1)} `)));
    }) ?? null
  );
}

/**
 * Words that state a fact about the product. If a draft uses one and the merchant never said it (in the
 * facts, the attributes or the brand's approved claims), the merchant is asked to check it.
 */
export const RISKY_CLAIM_TERMS = [
  "100%", "pure", "organic", "certified", "guaranteed", "guarantee", "waterproof", "water resistant", "hypoallergenic", "anti-bacterial", "antibacterial",
  "clinically", "dermatologically", "doctor recommended", "cure", "cures", "treat", "treats", "heal", "heals", "prevent", "prevents", "medical grade",
  "shrink-proof", "fade-proof", "colourfast", "colorfast", "handmade", "handwoven", "sustainable", "eco-friendly", "best", "no. 1", "number one", "lifetime",
] as const;

/** Banned-claim and unsupported-fact guard. Pure. */
export function guardCopy(text: string, facts: Pick<Facts, "name" | "productType" | "facts" | "attributes">, brand: CopyContext["brand"]): { warnings: string[]; requiresHumanReview: boolean } {
  const check = checkTextAgainstClaims(text, brand);
  const warnings = [...check.reasons];
  const said = ` ${foldForMatch([facts.name, facts.productType, ...facts.facts, ...Object.values(facts.attributes), ...brand.approvedClaims].join(" \n "))} `;
  const folded = ` ${foldForMatch(text)} `;
  const unsupported = RISKY_CLAIM_TERMS.filter((t) => {
    const f = foldForMatch(t);
    const present = new RegExp(`(^|[^\\p{L}\\p{N}])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u");
    return present.test(folded) && !present.test(said);
  });
  if (unsupported.length) warnings.push(`Check before saving: the draft says ${unsupported.map((u) => `"${u}"`).join(", ")}, which you did not enter as a fact.`);
  return { warnings, requiresHumanReview: check.requiresHumanReview || unsupported.length > 0 };
}

const allText = (d: Pick<CopyDraft, "title" | "description" | "features" | "metaTitle" | "metaDescription" | "altText">) =>
  [d.title, d.description, ...d.features, d.metaTitle, d.metaDescription, d.altText].join("\n");

/** Deterministic template draft. Uses only the merchant's words. */
export function buildTemplateDraft(input: CopyFacts, cx: CopyContext): CopyDraft {
  const facts = copyFactsSchema.parse(input);
  const attrs = attributeDrafts(cx.attributeDefs, facts.attributes);
  const known = attrs.filter((a) => a.status === "confirmed");
  const title = cut(facts.name || facts.productType || "Untitled product", 120);
  const brandName = cx.brand.brandName.trim() || cx.storeName;
  const lines = [
    sentence(facts.productType && foldForMatch(facts.productType) !== foldForMatch(title) ? `${title}, a ${facts.productType.toLowerCase()} from ${brandName}` : `${title} from ${brandName}`),
    ...known.map((a) => sentence(`${a.label}: ${a.value}`)),
    ...facts.facts.map(sentence),
  ].filter(Boolean);
  const description = lines.join(" ");
  const features = [...facts.facts.map((f) => f.replace(/[.\s]+$/, "")), ...known.map((a) => `${a.label}: ${a.value}`)].filter(Boolean).slice(0, 8);
  const draft = {
    title,
    description,
    features,
    metaTitle: cut(`${title} | ${cx.storeName}`, META_TITLE_MAX),
    metaDescription: cut(description, META_DESCRIPTION_MAX),
    altText: cut([title, known.find((a) => a.key === "fabric")?.value].filter(Boolean).join(", "), 160),
  };
  const guard = guardCopy(allText(draft), facts, cx.brand);
  return {
    source: "template",
    label: "Template draft",
    ...draft,
    suggestedCategory: suggestCategory(facts, cx.categories),
    attributes: attrs,
    questions: attrs.filter((a) => a.status === "needs_answer").map((a) => a.question),
    warnings: guard.warnings,
    requiresHumanReview: guard.requiresHumanReview,
    note: null,
  };
}

/* ---------------------------------------------------------------- AI draft */

const aiSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(3000),
  features: z.array(z.string().trim().min(1).max(160)).max(8).default([]),
  metaTitle: z.string().trim().max(200).default(""),
  metaDescription: z.string().trim().max(400).default(""),
  altText: z.string().trim().max(300).default(""),
  questions: z.array(z.string().trim().min(1).max(200)).max(8).default([]),
});

export function buildCopyPrompt(facts: Facts, cx: CopyContext): { system: string; user: string } {
  const rules = [
    "You write product listing drafts for an online store. Output ONE JSON object and nothing else.",
    'Keys: "title", "description", "features" (array, max 6), "metaTitle" (max 60 characters), "metaDescription" (max 155 characters), "altText" (one plain sentence describing the product photo), "questions" (array).',
    "Use ONLY the facts given. Never invent a fabric, composition, material, size, weight, origin, certification, award, health benefit, performance property, price, discount, delivery promise or guarantee.",
    'If a useful fact is missing, do not guess: add a short question to "questions" instead.',
    "No medical, health or legal claims. No superlatives such as best or number one. No emojis. Plain text, no HTML or markdown.",
    `Write in the language with code "${cx.brand.contentLanguage || "en"}".`,
    ...cx.copyRules,
    cx.brand.prohibitedClaims.length ? `Never use these phrases: ${cx.brand.prohibitedClaims.map((c) => `"${c}"`).join(", ")}.` : "",
  ].filter(Boolean);
  const user = JSON.stringify({
    store: cx.storeName,
    brand: { name: cx.brand.brandName, voice: cx.brand.voice, tone: cx.brand.toneNote, audience: cx.brand.targetAudience, approvedClaims: cx.brand.approvedClaims },
    product: { name: facts.name, type: facts.productType, facts: facts.facts, attributes: facts.attributes },
    missingAttributes: cx.attributeDefs.filter((d) => !facts.attributes[d.key]?.trim()).map((d) => d.label),
  });
  return { system: rules.join("\n"), user };
}

/** Turns a model answer into a draft, or null when it is not usable. Attributes always come from the merchant. */
export function parseAiCopy(text: string, facts: Facts, cx: CopyContext): CopyDraft | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const r = aiSchema.safeParse(raw);
  if (!r.success) return null;
  const strip = (s: string) => s.replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  const base = buildTemplateDraft(facts, cx);
  const draft = {
    title: cut(strip(r.data.title), 120),
    description: cut(strip(r.data.description), 3000),
    features: r.data.features.map(strip).filter(Boolean).slice(0, 8),
    metaTitle: cut(strip(r.data.metaTitle) || base.metaTitle, META_TITLE_MAX),
    metaDescription: cut(strip(r.data.metaDescription) || base.metaDescription, META_DESCRIPTION_MAX),
    altText: cut(strip(r.data.altText) || base.altText, 160),
  };
  const guard = guardCopy(allText(draft), facts, cx.brand);
  return {
    source: "ai",
    label: "AI draft",
    ...draft,
    suggestedCategory: base.suggestedCategory,
    attributes: base.attributes,
    questions: [...new Set([...base.questions, ...r.data.questions.map(strip)])].slice(0, 10),
    warnings: guard.warnings,
    requiresHumanReview: true, // a person always reads an AI draft before saving
    note: null,
  };
}

export async function loadCopyContext(db: Db, ctx: TenantContext, storeId: string): Promise<CopyContext> {
  const store = await getStore(db, ctx, storeId);
  const industry = resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id));
  const brand = can(ctx.role, "brand.read") ? (await getBrandProfile(db, ctx, store.id)).content : null;
  const categories = store.mode === "native" ? await listCategories(db, ctx, store.id) : [];
  return {
    storeName: store.name,
    brand: {
      brandName: brand?.brandName ?? "",
      voice: brand?.voice ?? null,
      toneNote: brand?.toneNote ?? "",
      targetAudience: brand?.targetAudience ?? "",
      contentLanguage: brand?.contentLanguage ?? "en",
      approvedClaims: brand?.approvedClaims ?? [],
      prohibitedClaims: brand?.prohibitedClaims ?? [],
      regulatedCategory: brand?.regulatedCategory ?? false,
    },
    attributeDefs: industry.copyAttributes,
    copyRules: industry.copyRules,
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
  };
}

export interface CopyAvailability {
  aiConfigured: boolean;
  attributeDefs: CopyAttributeDef[];
}

export async function getCopyAvailability(db: Db, ctx: TenantContext, storeId: string): Promise<CopyAvailability> {
  authorize(ctx, "catalogue.read");
  const store = await getStore(db, ctx, storeId);
  const industry = resolveIndustryAi(await storeLineage(db, ctx.tenantId, store.id));
  return { aiConfigured: (await resolveTenantAiProvider(db, ctx, "text")).configured, attributeDefs: industry.copyAttributes };
}

/**
 * Drafts copy. `mode: "ai"` uses the organization's text provider when one is configured; otherwise, or on
 * any failure, the template draft is returned with a note saying why. Never throws for a provider problem.
 */
export async function draftProductCopy(db: Db, ctx: TenantContext, storeId: string, input: CopyFacts, mode: "template" | "ai" = "template"): Promise<CopyDraft> {
  authorize(ctx, "creative.use");
  const parsed = copyFactsSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Check what you entered and try again.");
  const facts = parsed.data;
  if (!facts.name && !facts.productType) throw new DomainError("validation", "Enter a product name first.", { name: "Enter a product name." });
  const cx = await loadCopyContext(db, ctx, storeId);
  const template = buildTemplateDraft(facts, cx);
  if (mode !== "ai") return template;

  const res = await resolveTenantAiProvider(db, ctx, "text");
  if (!res.configured) return { ...template, note: "AI drafts need an AI key. This is a template draft built from what you typed." };
  try {
    const adapter = tenantTextAdapter(res);
    const ai = new AiService(db, { providers: [adapter], routing: { version: "tenant-key-1", preferences: { default: [adapter.id] }, maxFallbacks: 0 }, maxRetries: 1, timeoutMs: 45_000, capExempt: res.source === "tenant" });
    const prompt = buildCopyPrompt(facts, cx);
    const out = await ai.invoke(ctx, {
      requestId: `copy:${facts.requestId ?? crypto.randomUUID()}`,
      featureKey: COPY_FEATURE_KEY,
      taskType: "product_content",
      storeId,
      dataSensitivity: "internal",
      requiredCapabilities: ["structured_output"],
      maxOutputTokens: 1200,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
    });
    const draft = parseAiCopy(out.text, facts, cx);
    if (!draft) return { ...template, note: "The AI answer could not be used, so this is a template draft built from what you typed. The request was still counted in your AI usage." };
    return draft;
  } catch (e) {
    const why = isDomainError(e) ? e.message : "The AI provider could not be reached.";
    return { ...template, note: `${why} This is a template draft built from what you typed.` };
  }
}

/* -------------------------------------------------------------- size guide */

const sizeGuideInput = z.object({
  unit: z.enum(["cm", "in"]),
  measures: z.array(clean(30).refine((v) => v.length > 0)).min(1).max(6),
  rows: z
    .array(z.object({ size: clean(20).refine((v) => v.length > 0, "Enter a size."), values: z.array(clean(12)).max(6) }))
    .min(1)
    .max(20),
});
export type SizeGuideInput = z.input<typeof sizeGuideInput>;

/**
 * Size guide draft from the merchant's own measurements. No number is invented, converted or rounded;
 * a missing cell stays empty and is listed so the merchant can fill it.
 */
export function buildSizeGuideDraft(input: SizeGuideInput): { guide: { unit: "cm" | "in"; measures: string[]; rows: { size: string; values: string[] }[]; note: string }; missing: string[] } {
  const r = sizeGuideInput.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Enter at least one size and one measurement name.");
  const { unit, measures, rows } = r.data;
  const numeric = /^\d{1,4}([.,]\d{1,2})?(\s*[-–]\s*\d{1,4}([.,]\d{1,2})?)?$/;
  const missing: string[] = [];
  const outRows = rows.map((row) => {
    const values = measures.map((m, i) => {
      const v = (row.values[i] ?? "").trim();
      if (!v) missing.push(`${row.size} ${m}`);
      else if (!numeric.test(v)) throw new DomainError("validation", `"${v}" is not a measurement. Use a number such as 96 or a range such as 94-98.`);
      return v;
    });
    return { size: row.size, values };
  });
  const unitWord = unit === "cm" ? "centimetres" : "inches";
  const note = `Measurements are in ${unitWord} and were provided by the seller. Measure a garment you already own laid flat and compare: ${measures.join(", ").toLowerCase()}. Between two sizes, choose by the measurement that matters most to you.`;
  return { guide: { unit, measures, rows: outRows, note }, missing };
}
