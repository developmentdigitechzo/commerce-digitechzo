import { z } from "zod";
import { CONTROL_ANY, CONTROL_EXCEPT_NEWLINE, looksLikeHtml } from "@/lib/brand-profile";
import { checkLink, internalTarget } from "./link";
import { getPack } from "./registry";
import { SECTION_LIBRARY } from "./sections";
import { FOOTER_VARIANTS, SECTION_TYPES, type DesignPack, type HomeConfig, type SectionType } from "./types";

export const LIMITS = { headline: 80, body: 400, ctaLabel: 30, slug: 80 } as const;

function plain(max: number, label: string, multiline = false) {
  const control = multiline ? CONTROL_EXCEPT_NEWLINE : CONTROL_ANY;
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .refine((v) => v.isWellFormed(), "Remove invalid or broken characters.")
    .refine((v) => !control.test(v), "Remove special control characters.")
    .refine((v) => !looksLikeHtml(v), "Plain text only: remove tags and scripts.");
}
const slug = z.string().trim().toLowerCase().min(1).max(LIMITS.slug).regex(/^[a-z0-9][a-z0-9-]*$/, "Not a valid product or category.");

const content = z
  .object({
    headline: plain(LIMITS.headline, "Headline").optional(),
    body: plain(LIMITS.body, "Supporting text", true).optional(),
    ctaLabel: plain(LIMITS.ctaLabel, "Button label").optional(),
    ctaHref: z.string().optional(),
    productSlugs: z.array(slug).max(8, "Choose at most 8 products.").optional(),
    categorySlugs: z.array(slug).max(8, "Choose at most 8 categories.").optional(),
  })
  .strict();

const section = z
  .object({
    key: z.enum(SECTION_TYPES, { error: "Unknown section." }),
    variant: z.string().min(1).max(40),
    visible: z.boolean(),
    content,
  })
  .strict();

export const homeConfigSchema = z
  .object({
    schema: z.literal(1),
    packId: z.string().min(1).max(60),
    packVersion: z.number().int().min(1).max(10_000),
    paletteId: z.string().min(1).max(40),
    footerVariant: z.enum(FOOTER_VARIANTS),
    sections: z.array(section).max(SECTION_TYPES.length),
  })
  .strict();

export type ConfigIssues = Record<string, string>;
export type ValidatedConfig = { ok: true; config: HomeConfig; pack: DesignPack } | { ok: false; errors: ConfigIssues };

/**
 * Validates untrusted config JSON against the schema AND the pack it names (variants allowed by the pack,
 * palette exists, fields allowed for that section, CTA label and link together). Error keys are
 * `sections.<index>.<field>` so the editor can show them next to the field.
 */
export function validateHomeConfig(raw: unknown): ValidatedConfig {
  const parsed = homeConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: ConfigIssues = {};
    for (const i of parsed.error.issues) {
      const k = i.path.join(".") || "_form";
      if (!(k in errors)) errors[k] = i.message;
    }
    return { ok: false, errors };
  }
  const cfg = parsed.data as HomeConfig;
  const errors: ConfigIssues = {};
  const pack = getPack(cfg.packId);
  if (!pack) return { ok: false, errors: { packId: "Choose a design pack from the list." } };
  if (!pack.palettes.some((p) => p.id === cfg.paletteId)) errors.paletteId = "Choose a colour palette from this pack.";
  const seen = new Set<SectionType>();
  cfg.sections.forEach((s, i) => {
    const at = (f: string) => `sections.${i}.${f}`;
    if (seen.has(s.key)) errors[at("key")] = "Each section can appear once.";
    seen.add(s.key);
    const rule = pack.sections.find((r) => r.type === s.key);
    if (!rule) {
      errors[at("key")] = "This section is not part of the chosen design pack.";
      return;
    }
    if (!rule.allowedVariants.includes(s.variant)) errors[at("variant")] = "Choose a layout from the list.";
    const f = SECTION_LIBRARY[s.key].fields;
    const c = s.content;
    if (c.headline !== undefined && !f.headline) errors[at("headline")] = "This section has no headline.";
    if (c.body !== undefined && !f.body) errors[at("body")] = "This section has no supporting text.";
    if ((c.ctaLabel !== undefined || c.ctaHref !== undefined) && !f.cta) errors[at("ctaLabel")] = "This section has no button.";
    if (c.productSlugs && c.productSlugs.length > 0 && f.products === 0) errors[at("productSlugs")] = "This section does not use chosen products.";
    if (c.productSlugs && c.productSlugs.length > f.products && f.products > 0) errors[at("productSlugs")] = `Choose at most ${f.products} product${f.products === 1 ? "" : "s"}.`;
    if (c.categorySlugs && c.categorySlugs.length > 0 && f.categories === 0) errors[at("categorySlugs")] = "This section does not use chosen categories.";
    if (c.categorySlugs && c.categorySlugs.length > f.categories && f.categories > 0) errors[at("categorySlugs")] = `Choose at most ${f.categories} categor${f.categories === 1 ? "y" : "ies"}.`;
    const label = (c.ctaLabel ?? "").trim();
    const href = (c.ctaHref ?? "").trim();
    if (label && !href) errors[at("ctaHref")] = "Add where the button should go.";
    if (href) {
      const r = checkLink(href);
      if (!r.ok) errors[at("ctaHref")] = r.message;
      else if (!r.external && !internalTarget(r.href)) errors[at("ctaHref")] = "Choose Home, Shop, a category, a product, a page or the cart, or paste a full https:// address.";
      else if (!label) errors[at("ctaLabel")] = "Add the button text.";
    }
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  // Normalise: dedupe slugs, drop empty strings, store normalised links.
  const sections = cfg.sections.map((s) => {
    const c = { ...s.content };
    for (const k of ["headline", "body", "ctaLabel", "ctaHref"] as const) if (c[k] !== undefined && c[k] === "") delete c[k];
    if (c.ctaHref) {
      const r = checkLink(c.ctaHref);
      if (r.ok) c.ctaHref = r.href;
    }
    if (c.productSlugs) c.productSlugs = [...new Set(c.productSlugs)];
    if (c.categorySlugs) c.categorySlugs = [...new Set(c.categorySlugs)];
    if (c.productSlugs?.length === 0) delete c.productSlugs;
    if (c.categorySlugs?.length === 0) delete c.categorySlugs;
    return { ...s, content: c };
  });
  return { ok: true, config: { ...cfg, sections }, pack };
}
