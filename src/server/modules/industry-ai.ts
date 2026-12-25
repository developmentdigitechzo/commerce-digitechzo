/**
 * Industry AI capability registry. Extends the capability registry (capabilities.ts) and the template packs
 * (template-packs.ts): each industry pack id declares the AI add-ons, studio creative directions and copy
 * attributes it brings. A store gets them automatically from its active template lineage (base -> archetype
 * -> industry); nothing here is hardcoded into product screens.
 *
 * Status truthfulness: `available` = built and tested in this code base. `planned` = not built; the UI says
 * "Planned" and nothing can be switched on. An available add-on that needs a model additionally shows
 * "Needs AI key" until the organization has configured a provider that supports it.
 *
 * Pure data + pure functions. Add an industry by adding data here, not code in core.
 */
import type { StudioDirection } from "@/server/studio/types";
import { builtInPacks } from "./template-packs";

export type AiAddOnStatus = "available" | "planned";
export type AiRequirement = "none" | "text_ai" | "image_ai";
export type AiAddOnState = "available" | "needs_ai_key" | "planned";

export interface AiAddOnDef {
  key: string;
  name: string;
  description: string;
  status: AiAddOnStatus;
  /** What must be configured for the AI part to run. */
  requires: AiRequirement;
  /** True when a useful non-AI version works with no key (then the state is Available, with a note). */
  worksWithoutKey: boolean;
  withoutKeyNote?: string;
  audience: "merchant" | "shopper";
  /** Shopper-facing add-ons are OFF until the merchant switches them on per store. */
  merchantToggle: boolean;
  /** Regulated territory: must not be built or switched on before a compliance review (see DECISIONS.md). */
  requiresComplianceReview: boolean;
}

const a = (def: Omit<AiAddOnDef, "worksWithoutKey" | "merchantToggle" | "requiresComplianceReview"> & Partial<AiAddOnDef>): AiAddOnDef => ({
  worksWithoutKey: false,
  merchantToggle: false,
  requiresComplianceReview: false,
  ...def,
});

export const TRY_ON_KEY = "apparel_virtual_try_on";

export const AI_ADDONS: readonly AiAddOnDef[] = [
  a({
    key: "product_studio",
    name: "Product Studio photos",
    description: "Turn one phone photo into several listing-ready images. You pick the ones to keep.",
    status: "available",
    requires: "image_ai",
    worksWithoutKey: true,
    withoutKeyNote: "Works now with real photo enhancements (crops, light balance, light backdrop). AI scenes need an AI key that supports images.",
    audience: "merchant",
  }),
  a({
    key: "product_copy",
    name: "Product copy drafts",
    description: "Draft the title, description, features, search title and description, and image descriptions from the facts you enter.",
    status: "available",
    requires: "text_ai",
    worksWithoutKey: true,
    withoutKeyNote: "Works now as a template draft built only from what you type. AI wording needs an AI key.",
    audience: "merchant",
  }),
  a({
    key: "apparel_copy_attributes",
    name: "Clothing details in drafts",
    description: "Drafts ask for fabric, fit, occasion and care, and use only what you confirm. Unknown details become questions, never guesses.",
    status: "available",
    requires: "none",
    audience: "merchant",
  }),
  a({
    key: "apparel_size_guide",
    name: "Size guide draft",
    description: "Builds a size table and a short how-to-measure note from the measurements you enter. No measurement is invented.",
    status: "available",
    requires: "none",
    audience: "merchant",
  }),
  a({
    key: TRY_ON_KEY,
    name: "Virtual try-on",
    description: "Shoppers upload or take a photo and see an AI preview of themselves wearing the item. Off until you switch it on.",
    status: "available",
    requires: "image_ai",
    audience: "shopper",
    merchantToggle: true,
  }),
  a({
    key: "health_guided_product_finder",
    name: "Guided product finder",
    description: "Helps shoppers find products by need. Not built: it touches medical advice and needs a compliance review first.",
    status: "planned",
    requires: "text_ai",
    audience: "shopper",
    merchantToggle: true,
    requiresComplianceReview: true,
  }),
];

const ADDON_BY_KEY = new Map(AI_ADDONS.map((x) => [x.key, x]));
export const getAiAddOn = (key: string): AiAddOnDef | undefined => ADDON_BY_KEY.get(key);

export interface CopyAttributeDef {
  key: string;
  label: string;
  /** Asked when the merchant has not filled the attribute. */
  question: string;
  placeholder?: string;
  options?: string[];
}

export interface IndustryAiPack {
  /** Template pack id (template-packs.ts), or an industry id that has no template pack yet. */
  id: string;
  industryName: string;
  /** False = an industry whose template pack is not built; listed only so its add-ons can show as Planned. */
  hasTemplatePack: boolean;
  addOns: string[];
  /** AI creative directions (prompts live in the pack, not in core). */
  studioDirections: StudioDirection[];
  copyAttributes: CopyAttributeDef[];
  /** Extra writing rules for this industry, given to the copy drafter. */
  copyRules: string[];
}

const basePack: IndustryAiPack = {
  id: "base",
  industryName: "All stores",
  hasTemplatePack: true,
  addOns: ["product_studio", "product_copy"],
  studioDirections: [
    { key: "studio_white", label: "Studio white background", description: "The product on a clean white studio background with soft, even light.", prompt: "Place the product on a seamless pure white studio background with soft, even lighting and a faint natural shadow under it." },
    { key: "detail_closeup", label: "Detail close-up", description: "A closer view that shows texture and finish.", prompt: "Create a closer, well-lit view of the same product that shows its texture and finish, on a neutral background." },
  ],
  copyAttributes: [],
  copyRules: [],
};

const apparelPack: IndustryAiPack = {
  id: "apparel-fashion",
  industryName: "Apparel & Fashion",
  hasTemplatePack: true,
  addOns: ["apparel_copy_attributes", "apparel_size_guide", TRY_ON_KEY],
  studioDirections: [
    { key: "apparel_lifestyle", label: "Lifestyle scene", description: "The garment in a natural everyday setting.", prompt: "Show the same garment in a tasteful, natural everyday setting with soft daylight. No people." },
    { key: "apparel_flat_lay", label: "Flat-lay", description: "The garment laid flat, seen from above.", prompt: "Show the same garment neatly laid flat on a light neutral surface, photographed from directly above." },
    { key: "apparel_on_model", label: "On a model", description: "The garment worn by a model. Check carefully that the garment itself is unchanged.", prompt: "Show the same garment worn by an adult model standing in a neutral studio, full garment visible. The garment must match the photo exactly." },
  ],
  copyAttributes: [
    { key: "fabric", label: "Fabric", question: "What is the fabric (for example cotton, linen, a blend)?", placeholder: "e.g. Cotton" },
    { key: "fit", label: "Fit", question: "How does it fit (regular, slim, relaxed, oversized)?", options: ["Regular", "Slim", "Relaxed", "Oversized"] },
    { key: "occasion", label: "Occasion", question: "What is it for (daily wear, office, festive, party)?", placeholder: "e.g. Daily wear" },
    { key: "care", label: "Care", question: "How should it be washed and cared for?", placeholder: "e.g. Machine wash cold" },
  ],
  copyRules: [
    "Never state a fabric composition, GSM, thread count, shrinkage, colour-fastness or size accuracy that the merchant did not enter.",
    "Do not promise how the garment fits a particular body; describe the fit only with the merchant's own word.",
  ],
};

const healthPack: IndustryAiPack = {
  id: "health-wellness",
  industryName: "Health & Wellness",
  hasTemplatePack: false,
  addOns: ["health_guided_product_finder"],
  studioDirections: [],
  copyAttributes: [],
  copyRules: ["Never state or imply that a product diagnoses, treats, cures or prevents any disease or condition."],
};

export const INDUSTRY_AI_PACKS: readonly IndustryAiPack[] = [basePack, apparelPack, healthPack];
const PACK_BY_ID = new Map(INDUSTRY_AI_PACKS.map((p) => [p.id, p]));

/** Registry self-check (tests): unique keys, known add-ons, prompts present, planned add-ons never toggle-able as built. */
export function validateIndustryAiRegistry(): string[] {
  const errors: string[] = [];
  if (new Set(AI_ADDONS.map((x) => x.key)).size !== AI_ADDONS.length) errors.push("Duplicate AI add-on key.");
  for (const x of AI_ADDONS) {
    if (x.requiresComplianceReview && x.status !== "planned") errors.push(`${x.key}: needs a compliance review, so it must stay planned.`);
    if (x.worksWithoutKey && !x.withoutKeyNote) errors.push(`${x.key}: say what works without a key.`);
  }
  const directionKeys = new Set<string>();
  for (const p of INDUSTRY_AI_PACKS) {
    if (p.hasTemplatePack && !builtInPacks().has(p.id)) errors.push(`${p.id}: no such template pack.`);
    for (const k of p.addOns) if (!ADDON_BY_KEY.has(k)) errors.push(`${p.id}: unknown add-on ${k}.`);
    for (const d of p.studioDirections) {
      if (directionKeys.has(d.key)) errors.push(`Duplicate studio direction ${d.key}.`);
      directionKeys.add(d.key);
      if (!d.prompt?.trim()) errors.push(`${d.key}: an AI direction needs a prompt.`);
    }
  }
  return errors;
}

export interface ResolvedIndustryAi {
  industryName: string;
  addOns: AiAddOnDef[];
  studioDirections: StudioDirection[];
  copyAttributes: CopyAttributeDef[];
  copyRules: string[];
}

/** Merges the AI packs along a template lineage (ids as recorded in the store's configuration version). */
export function resolveIndustryAi(lineageIds: readonly string[]): ResolvedIndustryAi {
  const ids = lineageIds.includes("base") ? [...lineageIds] : ["base", ...lineageIds];
  const packs = ids.map((id) => PACK_BY_ID.get(id)).filter((p): p is IndustryAiPack => !!p && p.hasTemplatePack);
  const uniq = <T,>(items: T[], k: (x: T) => string) => [...new Map(items.map((x) => [k(x), x])).values()];
  return {
    industryName: packs[packs.length - 1]?.industryName ?? basePack.industryName,
    addOns: uniq(packs.flatMap((p) => p.addOns), (x) => x).map((k) => ADDON_BY_KEY.get(k)!),
    studioDirections: uniq(packs.flatMap((p) => p.studioDirections), (d) => d.key),
    copyAttributes: uniq(packs.flatMap((p) => p.copyAttributes), (c) => c.key),
    copyRules: packs.flatMap((p) => p.copyRules),
  };
}

/** Add-ons of industries this store has NOT chosen (shown as "other industries", never as available here). */
export function otherIndustryAddOns(lineageIds: readonly string[]): { industryName: string; addOn: AiAddOnDef }[] {
  const mine = new Set(resolveIndustryAi(lineageIds).addOns.map((x) => x.key));
  return INDUSTRY_AI_PACKS.filter((p) => p.id !== "base" && !lineageIds.includes(p.id)).flatMap((p) =>
    p.addOns.filter((k) => !mine.has(k)).map((k) => ({ industryName: p.industryName, addOn: ADDON_BY_KEY.get(k)! })),
  );
}

/** The truthful state shown to the merchant. */
export function addOnState(def: AiAddOnDef, configured: { text: boolean; image: boolean }): AiAddOnState {
  if (def.status === "planned") return "planned";
  if (def.requires === "none" || def.worksWithoutKey) return "available";
  return (def.requires === "text_ai" ? configured.text : configured.image) ? "available" : "needs_ai_key";
}

export const ADDON_STATE_LABEL: Record<AiAddOnState, string> = { available: "Available", needs_ai_key: "Needs AI key", planned: "Planned" };
