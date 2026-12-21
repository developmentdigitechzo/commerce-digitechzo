import { contrastRatio } from "./contrast";
import { APPAREL_PACK } from "./packs/apparel";
import { GENERAL_PACK } from "./packs/general";
import { SECTION_LIBRARY, variantIds } from "./sections";
import { FOOTER_VARIANTS, SECTION_TYPES, type DesignPack, type PackTokens } from "./types";

const HEX = /^#[0-9a-f]{6}$/i;
const TEXT_PAIRS: [keyof PackTokens, keyof PackTokens, number][] = [
  ["text", "bg", 4.5],
  ["text", "surface", 4.5],
  ["muted", "bg", 4.5],
  ["muted", "surface", 4.5],
  ["onPrimary", "primary", 4.5],
  ["accentText", "bg", 4.5],
  ["accentText", "surface", 4.5],
  ["announcementText", "announcementBg", 4.5],
  ["primary", "bg", 4.5],
];

/** Returns a list of human-readable problems. Empty = the pack is valid. */
export function packProblems(p: DesignPack): string[] {
  const out: string[] = [];
  const err = (m: string) => out.push(`${p.id}: ${m}`);
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(p.id)) err("id must be lower-case letters, digits and dashes");
  if (!Number.isInteger(p.version) || p.version < 1) err("version must be a positive integer");
  if (p.palettes.length === 0) err("needs at least one palette");
  const paletteIds = new Set<string>();
  for (const pal of p.palettes) {
    if (paletteIds.has(pal.id)) err(`duplicate palette ${pal.id}`);
    paletteIds.add(pal.id);
    for (const [k, v] of Object.entries(pal.tokens)) if (!HEX.test(v)) err(`palette ${pal.id}: ${k} is not #rrggbb`);
    if (Object.values(pal.tokens).every((v) => HEX.test(v))) {
      for (const [fg, bg, min] of TEXT_PAIRS) {
        const r = contrastRatio(pal.tokens[fg], pal.tokens[bg]);
        if (r < min) err(`palette ${pal.id}: ${fg} on ${bg} is ${r.toFixed(2)}:1, needs ${min}:1`);
      }
    }
  }
  if (!paletteIds.has(p.defaultPalette)) err("defaultPalette is not one of the palettes");
  if (!/^\d+px$/.test(p.radius)) err("radius must be in px");
  if (!FOOTER_VARIANTS.includes(p.defaultFooter)) err("unknown default footer");
  if (!p.productCard.aspect.match(/^\d+ \/ \d+$/)) err("card aspect must look like '4 / 5'");
  const seen = new Set<string>();
  for (const rule of p.sections) {
    if (!SECTION_TYPES.includes(rule.type)) {
      err(`unknown section ${rule.type}`);
      continue;
    }
    if (seen.has(rule.type)) err(`section ${rule.type} listed twice`);
    seen.add(rule.type);
    const valid = variantIds(rule.type);
    for (const v of rule.allowedVariants) if (!valid.includes(v)) err(`section ${rule.type}: unknown variant ${v}`);
    if (rule.allowedVariants.length === 0) err(`section ${rule.type}: no allowed variants`);
    if (!rule.allowedVariants.includes(rule.defaultVariant)) err(`section ${rule.type}: default variant is not allowed`);
  }
  const hero = p.sections.find((s) => s.type === "hero");
  if (!hero) err("a hero section is required");
  else if (hero.allowedVariants.length < 4) err("hero needs at least 4 variants");
  for (const t of Object.keys(p.copy)) if (!(t in SECTION_LIBRARY)) err(`copy for unknown section ${t}`);
  return out;
}

export class PackError extends Error {}

export function validatePack(p: DesignPack): DesignPack {
  const problems = packProblems(p);
  if (problems.length > 0) throw new PackError(`Invalid design pack: ${problems.join("; ")}`);
  return p;
}

/** Built-in packs. Adding an industry means adding a pack file here, nothing else. */
const PACKS: DesignPack[] = [APPAREL_PACK, GENERAL_PACK].map(validatePack);
const BY_ID = new Map(PACKS.map((p) => [p.id, p]));

export const DEFAULT_PACK_ID = GENERAL_PACK.id;

export function listPacks(): DesignPack[] {
  return PACKS;
}
export function getPack(id: string): DesignPack | null {
  return BY_ID.get(id) ?? null;
}

/** Suggests a pack from free text such as the brand profile industry. Returns null when nothing matches. */
export function suggestPack(industry: string | null | undefined): DesignPack | null {
  const words = (industry ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.length === 0) return null;
  return PACKS.find((p) => p.industryHints.some((h) => words.includes(h))) ?? null;
}

const SPACING = { tight: "gap-10 sm:gap-12", regular: "gap-12 sm:gap-16", roomy: "gap-14 sm:gap-24" } as const;
export function sectionGapClass(p: DesignPack): string {
  return SPACING[p.spacing.sections];
}
const CARD_GAP = { tight: "gap-x-2 gap-y-6 sm:gap-x-4", regular: "gap-x-3 gap-y-8 sm:gap-x-5", roomy: "gap-x-4 gap-y-10 sm:gap-x-7" } as const;
export function cardGapClass(p: DesignPack): string {
  return CARD_GAP[p.spacing.cards];
}

/** CSS variables for the storefront root: colours from the chosen palette, type scale, radius. */
export function designStyleVars(pack: DesignPack, paletteId: string): Record<string, string> {
  const pal = pack.palettes.find((x) => x.id === paletteId) ?? pack.palettes.find((x) => x.id === pack.defaultPalette)!;
  const t = pal.tokens;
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
    "--sf-display": pack.typography.display,
    "--sf-body": pack.typography.body,
    "--sf-radius": pack.radius,
    "--sf-fs-hero": pack.typography.scale.hero,
    "--sf-fs-h2": pack.typography.scale.h2,
    "--sf-fs-h3": pack.typography.scale.h3,
    "--sf-fs-lead": pack.typography.scale.lead,
    "--sf-track-display": pack.typography.tracking.display,
    "--sf-track-label": pack.typography.tracking.label,
  };
}
