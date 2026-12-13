/**
 * Template pack format and inheritance resolver. Pure: no database, no clock, no I/O.
 *
 * A pack is versioned data. Packs form a chain base -> archetype -> industry (strategy layers L0 -> L1 -> L2).
 * `resolveTemplate` merges the chain deterministically (child wins on the same key) and rejects cycles,
 * unknown references, wrong layering, unknown capabilities and unmet capability dependencies.
 *
 * Extension point (later phase, NOT built): an AI configuration assistant may only produce a pack-shaped
 * proposal, which must pass `packSchema` + `resolveTemplate` and be previewed and approved by the merchant
 * like any other pack. No AI provider is called anywhere in this module.
 */
import { z } from "zod";
import {
  CAPABILITIES,
  type CapabilityDef,
  defaultEnabledCapabilityKeys,
  getCapability,
  sortCapabilityKeys,
  validateCapabilityRegistry,
} from "./capabilities";
import type { AttributeDef, CategoryDef, CatalogueSuggestionValue, CommerceSuggestions, OnboardingCopy, OptionAxis, RecipeRef, StoreConfigSnapshot } from "./template-types";

const key = z.string().trim().regex(/^[a-z][a-z0-9_]{0,39}$/, "Use lowercase letters, numbers and underscores.");
const packId = z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, "Use lowercase letters, numbers and hyphens.");
const text = (max: number) => z.string().trim().min(1).max(max);

const attributeSchema = z.strictObject({
  key,
  label: text(60),
  type: z.enum(["text", "select", "multiselect", "number", "boolean"]),
  options: z.array(text(60)).min(1).max(50).optional(),
  required: z.boolean().default(false),
  help: text(160).optional(),
});

const axisSchema = z.strictObject({
  key,
  label: text(60),
  values: z.array(text(40)).max(40).default([]),
  freeText: z.boolean().default(false),
});

const categorySchema = z.strictObject({
  slug: z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens.").max(60),
  name: text(80),
});

const recipeSchema = z.strictObject({ key, title: text(80), description: text(240) });

export const packSchema = z.strictObject({
  id: packId,
  version: z.number().int().min(1).max(10_000),
  kind: z.enum(["base", "archetype", "industry"]),
  extends: packId.nullable(),
  name: text(80),
  description: text(300),
  attributes: z.array(attributeSchema).max(40).default([]),
  optionAxes: z.array(axisSchema).max(5).default([]),
  categories: z.array(categorySchema).max(40).default([]),
  /** Only values that carry no money or legal claim. Shipping fees and tax rates cannot be expressed here on purpose. */
  commerceSettings: z.strictObject({ taxInclusive: z.boolean().optional() }).default({}),
  catalogueSuggestions: z.record(key, z.union([z.string().max(120), z.number().finite(), z.boolean()])).default({}),
  capabilities: z.strictObject({ enable: z.array(key).max(60).default([]), disable: z.array(key).max(60).default([]) }).default({ enable: [], disable: [] }),
  /** References only: nothing is activated by applying a template. */
  automationRecipes: z.array(recipeSchema).max(20).default([]),
  /** Shown to the merchant as suggestions. They never change store data by themselves. */
  suggestions: z.strictObject({ country: z.string().length(2).optional(), currency: z.string().length(3).optional(), note: text(240).optional() }).default({}),
  onboarding: z.strictObject({ headline: text(100), summary: text(300), steps: z.array(text(160)).max(10).default([]) }),
});
export type TemplatePack = z.output<typeof packSchema>;
export type TemplatePackInput = z.input<typeof packSchema>;

export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

function dupes<T>(items: T[], k: (x: T) => string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const i of items) {
    const v = k(i);
    if (seen.has(v)) out.push(v);
    seen.add(v);
  }
  return out;
}

/** Parses one pack and checks duplicates inside it. Throws TemplateError with every problem found. */
export function parsePack(input: unknown): TemplatePack {
  const r = packSchema.safeParse(input);
  if (!r.success) {
    const id = typeof (input as { id?: unknown })?.id === "string" ? (input as { id: string }).id : "(unknown)";
    throw new TemplateError(`Template pack ${id} is invalid: ${r.error.issues.map((i) => `${i.path.join(".") || "pack"}: ${i.message}`).join("; ")}`);
  }
  const p = r.data;
  const problems: string[] = [];
  for (const d of dupes(p.attributes, (a) => a.key)) problems.push(`duplicate attribute ${d}`);
  for (const d of dupes(p.optionAxes, (a) => a.key)) problems.push(`duplicate option axis ${d}`);
  for (const d of dupes(p.categories, (a) => a.slug)) problems.push(`duplicate category ${d}`);
  for (const d of dupes(p.automationRecipes, (a) => a.key)) problems.push(`duplicate recipe ${d}`);
  for (const a of p.attributes) {
    if ((a.type === "select" || a.type === "multiselect") && !a.options) problems.push(`attribute ${a.key} needs options`);
    if (a.type !== "select" && a.type !== "multiselect" && a.options) problems.push(`attribute ${a.key} must not have options`);
  }
  for (const a of p.optionAxes) if (a.values.length === 0 && !a.freeText) problems.push(`option axis ${a.key} needs values or free text`);
  for (const k of [...p.capabilities.enable, ...p.capabilities.disable]) if (!getCapability(k)) problems.push(`unknown capability ${k}`);
  if (p.kind === "base" && p.extends !== null) problems.push("a base pack cannot extend another pack");
  if (p.kind !== "base" && p.extends === null) problems.push(`a ${p.kind} pack must extend another pack`);
  if (problems.length) throw new TemplateError(`Template pack ${p.id} is invalid: ${problems.join("; ")}`);
  return p;
}

export type PackSet = ReadonlyMap<string, TemplatePack>;

/** Builds a validated pack set. Unique ids; every pack parsed. */
export function buildPackSet(inputs: readonly unknown[]): PackSet {
  const map = new Map<string, TemplatePack>();
  for (const input of inputs) {
    const p = parsePack(input);
    if (map.has(p.id)) throw new TemplateError(`Duplicate template pack id ${p.id}.`);
    map.set(p.id, p);
  }
  return map;
}

const KIND_RANK = { base: 0, archetype: 1, industry: 2 } as const;
const MAX_DEPTH = 5;

/** Returns the chain root -> ... -> pack. Rejects unknown refs, cycles, bad layering and over-deep chains. */
export function inheritanceChain(packs: PackSet, id: string): TemplatePack[] {
  const chain: TemplatePack[] = [];
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur !== null) {
    if (seen.has(cur)) throw new TemplateError(`Template inheritance cycle: ${[...seen, cur].join(" -> ")}.`);
    seen.add(cur);
    const p = packs.get(cur);
    if (!p) throw new TemplateError(chain.length === 0 ? `Unknown template ${cur}.` : `Template ${chain[chain.length - 1]!.id} extends unknown template ${cur}.`);
    chain.unshift(p);
    if (chain.length > MAX_DEPTH) throw new TemplateError(`Template ${id} has an inheritance chain longer than ${MAX_DEPTH}.`);
    cur = p.extends;
  }
  if (chain[0]!.kind !== "base") throw new TemplateError(`Template ${id} must be rooted in a base pack.`);
  for (let i = 1; i < chain.length; i++) {
    if (KIND_RANK[chain[i]!.kind] <= KIND_RANK[chain[i - 1]!.kind]) {
      throw new TemplateError(`Template ${chain[i]!.id} (${chain[i]!.kind}) cannot extend ${chain[i - 1]!.id} (${chain[i - 1]!.kind}).`);
    }
  }
  return chain;
}

export interface ResolvedTemplate {
  id: string;
  version: number;
  name: string;
  description: string;
  kind: TemplatePack["kind"];
  lineage: { id: string; version: number; name: string }[];
  /** Available capabilities that are enabled. */
  capabilities: string[];
  /** Wanted but not built. */
  plannedCapabilities: string[];
  attributes: AttributeDef[];
  optionAxes: OptionAxis[];
  categories: CategoryDef[];
  commerceSettings: CommerceSuggestions;
  catalogueSuggestions: Record<string, CatalogueSuggestionValue>;
  automationRecipes: RecipeRef[];
  suggestions: TemplatePack["suggestions"];
  onboarding: OnboardingCopy;
}

/** Child entry replaces the parent's entry with the same key, keeping the parent's position. */
function mergeKeyed<T>(layers: T[][], k: (x: T) => string): T[] {
  const out: T[] = [];
  const index = new Map<string, number>();
  for (const layer of layers) {
    for (const item of layer) {
      const at = index.get(k(item));
      if (at === undefined) {
        index.set(k(item), out.length);
        out.push(item);
      } else out[at] = item;
    }
  }
  return out;
}

/** Deterministic: the same packs always give the same result. */
export function resolveTemplate(packs: PackSet, id: string): ResolvedTemplate {
  const regErrors = validateCapabilityRegistry();
  if (regErrors.length) throw new TemplateError(`Capability registry is invalid: ${regErrors.join("; ")}`);
  const chain = inheritanceChain(packs, id);
  const leaf = chain[chain.length - 1]!;

  const set = new Set<string>(defaultEnabledCapabilityKeys());
  for (const p of chain) {
    for (const k of p.capabilities.enable) set.add(k);
    for (const k of p.capabilities.disable) set.delete(k);
  }
  const missing: string[] = [];
  for (const k of set) {
    for (const d of getCapability(k)!.dependencies) if (!set.has(d)) missing.push(`${k} needs ${d}`);
  }
  if (missing.length) throw new TemplateError(`Template ${id} has unmet capability dependencies: ${missing.sort().join("; ")}.`);

  const sorted = sortCapabilityKeys(set);
  const onboarding = chain.reduce<OnboardingCopy>(
    (acc, p) => ({ headline: p.onboarding.headline, summary: p.onboarding.summary, steps: p.onboarding.steps.length ? p.onboarding.steps : acc.steps }),
    { headline: "", summary: "", steps: [] },
  );

  return {
    id: leaf.id,
    version: leaf.version,
    name: leaf.name,
    description: leaf.description,
    kind: leaf.kind,
    lineage: chain.map((p) => ({ id: p.id, version: p.version, name: p.name })),
    capabilities: sorted.filter((k) => getCapability(k)!.status === "available"),
    plannedCapabilities: sorted.filter((k) => getCapability(k)!.status === "planned"),
    attributes: mergeKeyed(chain.map((p) => p.attributes as AttributeDef[]), (a) => a.key),
    optionAxes: mergeKeyed(chain.map((p) => p.optionAxes as OptionAxis[]), (a) => a.key),
    categories: mergeKeyed(chain.map((p) => p.categories), (c) => c.slug),
    commerceSettings: Object.assign({}, ...chain.map((p) => p.commerceSettings)) as CommerceSuggestions,
    catalogueSuggestions: Object.assign({}, ...chain.map((p) => p.catalogueSuggestions)) as Record<string, CatalogueSuggestionValue>,
    automationRecipes: mergeKeyed(chain.map((p) => p.automationRecipes), (r) => r.key),
    suggestions: Object.assign({}, ...chain.map((p) => p.suggestions)) as TemplatePack["suggestions"],
    onboarding,
  };
}

/** The configuration a version records. */
export function toSnapshot(t: ResolvedTemplate): StoreConfigSnapshot {
  return {
    schema: 1,
    templateId: t.id,
    templateVersion: t.version,
    lineage: t.lineage.map(({ id, version }) => ({ id, version })),
    capabilities: [...t.capabilities],
    plannedCapabilities: [...t.plannedCapabilities],
    attributes: t.attributes.map((a) => ({ ...a })),
    optionAxes: t.optionAxes.map((a) => ({ ...a, values: [...a.values] })),
    categories: t.categories.map((c) => ({ ...c })),
    commerceSettings: { ...t.commerceSettings },
    catalogueSuggestions: { ...t.catalogueSuggestions },
    automationRecipes: t.automationRecipes.map((r) => ({ ...r })),
  };
}

export type { CapabilityDef };
export { CAPABILITIES };
