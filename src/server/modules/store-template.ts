/**
 * Default store template (T1). Called inside the store-creation transaction and re-runnable later.
 *
 * Provisioning is idempotent: every insert is `ON CONFLICT DO NOTHING` on a natural key, so running it twice
 * (or after a merchant archived/renamed a default) never duplicates or overwrites merchant edits.
 *
 * HOOKS for later provisioning steps (add a function to TEMPLATE_HOOKS; each receives the same executor and
 * must itself be idempotent and tenant/store scoped):
 *   1. provisionStorefrontDefaults   theme row, sections config, content pages, default categories  (this file)
 *   2. provisionCommerceSettings     orders/shipping/tax/payment defaults (all off), via the orders module
 *   3. recordInitialConfigVersion    capability rows + configuration version 1 (Base template), via template-provision.ts
 *   4. (future) default navigation, default email templates, default automation recipes
 */
import type { Db } from "@/server/db/factory";
import { categories, storePages, storeThemes, type Store } from "@/server/db/schema";
import { DEFAULT_SECTIONS } from "@/lib/storefront-themes";
import { ensureCommerceSettings } from "./order-settings";
import { recordInitialConfigVersion } from "./template-provision";

type Executor = Db;
type TemplateStore = Pick<Store, "id" | "tenantId" | "mode">;

export const TEMPLATE_MARKER = "[TEMPLATE]";

export const DEFAULT_CATEGORIES = [
  { name: "New arrivals", slug: "new-arrivals" },
  { name: "Featured", slug: "featured" },
  { name: "Sale", slug: "sale" },
] as const;

const NOTICE = `${TEMPLATE_MARKER} Placeholder text. Replace it with your own wording and have it reviewed by your own legal or tax advisor before you publish this page. DigiTechzo does not provide legal advice and this text makes no compliance claim.`;

export interface DefaultPage {
  templateKey: string;
  slug: string;
  title: string;
  body: string;
}

export const DEFAULT_PAGES: DefaultPage[] = [
  {
    templateKey: "about",
    slug: "about",
    title: "About us",
    body: `${NOTICE}\n\n# Our story\nTell customers who you are, what you sell and why you started.\n\n# What we care about\n- Describe the quality and care behind your products.\n- Say how customers can reach you.`,
  },
  {
    templateKey: "shipping",
    slug: "shipping",
    title: "Shipping",
    body: `${NOTICE}\n\n# Where we ship\nList the places you deliver to.\n\n# Delivery times and costs\nDescribe how long delivery usually takes and what it costs. Only state what you can actually do.`,
  },
  {
    templateKey: "returns",
    slug: "returns",
    title: "Returns and refunds",
    body: `${NOTICE}\n\n# Your return policy\nDescribe whether you accept returns, for how long, and who pays for return shipping.\n\n# Refunds\nExplain how and when a refund is issued.`,
  },
  {
    templateKey: "privacy",
    slug: "privacy",
    title: "Privacy",
    body: `${NOTICE}\n\n# What information you collect\nDescribe what customer information you collect and why.\n\n# How it is used and protected\nDescribe how you use, store and share it, and how customers can contact you about it.`,
  },
  {
    templateKey: "terms",
    slug: "terms",
    title: "Terms of sale",
    body: `${NOTICE}\n\n# Terms\nDescribe the terms that apply when someone buys from your store.`,
  },
];

export interface ProvisionResult {
  theme: boolean;
  categories: number;
  pages: number;
}

/** Hook 1: storefront defaults. Returns what was newly created (all zero/false when nothing was missing). */
export async function provisionStorefrontDefaults(tx: Executor, store: TemplateStore): Promise<ProvisionResult> {
  const theme = await tx
    .insert(storeThemes)
    .values({
      tenantId: store.tenantId,
      storeId: store.id,
      preset: "classic",
      tagline: "",
      announcement: "",
      sections: DEFAULT_SECTIONS.map((s) => ({ ...s })),
    })
    .onConflictDoNothing({ target: storeThemes.storeId })
    .returning({ id: storeThemes.id });

  const cats = await tx
    .insert(categories)
    .values(DEFAULT_CATEGORIES.map((c) => ({ tenantId: store.tenantId, storeId: store.id, name: c.name, slug: c.slug })))
    .onConflictDoNothing({ target: [categories.storeId, categories.slug] })
    .returning({ id: categories.id });

  const pages = await tx
    .insert(storePages)
    .values(
      DEFAULT_PAGES.map((p, i) => ({
        tenantId: store.tenantId,
        storeId: store.id,
        slug: p.slug,
        templateKey: p.templateKey,
        title: p.title,
        body: p.body,
        published: false,
        sort: (i + 1) * 10,
      })),
    )
    // Conflicts on either the template key (already provisioned) or the slug (merchant reused it) are skipped.
    .onConflictDoNothing()
    .returning({ id: storePages.id });

  return { theme: theme.length > 0, categories: cats.length, pages: pages.length };
}

/**
 * Hook 2: creates the store's commerce settings row with the orders module's defaults
 * (COD off, online payment off, shipping 0, tax 0). Merchants switch things on explicitly.
 */
export async function provisionCommerceSettings(tx: Executor, store: TemplateStore): Promise<void> {
  await ensureCommerceSettings(tx, store.tenantId, store.id);
}

export const TEMPLATE_HOOKS = ["provisionStorefrontDefaults", "provisionCommerceSettings", "recordInitialConfigVersion"] as const;

/** Runs every template hook for a native store. Safe to call repeatedly. */
export async function provisionStoreTemplate(tx: Executor, store: TemplateStore): Promise<ProvisionResult> {
  if (store.mode !== "native") return { theme: false, categories: 0, pages: 0 };
  const result = await provisionStorefrontDefaults(tx, store);
  await provisionCommerceSettings(tx, store);
  await recordInitialConfigVersion(tx, store);
  return result;
}
