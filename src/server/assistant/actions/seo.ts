import { z } from "zod";
import { getSeoMeta, upsertSeoMeta } from "@/server/modules/seo";
import { defineAction, type ActionModule, type ActionEnv } from "../types";
import { q, resolveNativeStore, resolveProduct, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const product = z.string().trim().max(120).optional().describe("Product name. Omit for the home page.");

async function target(env: ActionEnv, storeName: string | undefined, productRef: string | undefined) {
  const s = await resolveNativeStore(env, storeName);
  const p = productRef ? await resolveProduct(env, s, productRef) : null;
  return { s, p, entityType: p ? ("product" as const) : ("home" as const), entityId: p?.id ?? null, label: p ? `product ${q(p.name)}` : "the home page" };
}

export const seoActions: ActionModule = {
  module: "seo",
  actions: [
    defineAction({
      name: "seo.read",
      title: "Reading search settings",
      description: "Shows the search-engine title and description of the home page or of one product.",
      input: z.object({ product, store }),
      permission: "seo.manage",
      risk: "read",
      async execute(env, input) {
        const t = await target(env, input.store, input.product);
        const m = await getSeoMeta(env.db, env.ctx, t.s.id, t.entityType, t.entityId);
        return {
          status: "done",
          summary: m?.metaTitle || m?.metaDescription ? `Here are the search settings of ${t.label}.` : `No search title or description is saved for ${t.label} yet. The page uses automatic values.`,
          cards: [
            {
              kind: "facts",
              title: "Search settings",
              rows: [
                { label: "Page title", value: m?.metaTitle || "Automatic" },
                { label: "Description", value: m?.metaDescription || "Automatic" },
                { label: "Search engines", value: m?.robots === "noindex" ? "Hidden from search" : "Allowed" },
              ],
              href: storeHref(t.s, "/seo"),
              hrefLabel: "Open search settings",
            },
          ],
          data: { metaTitle: m?.metaTitle ?? "", metaDescription: m?.metaDescription ?? "", robots: m?.robots ?? "index" },
          target: { type: "store", id: t.s.id, storeId: t.s.id },
        };
      },
    }),
    defineAction({
      name: "seo.update",
      title: "Updating search settings",
      description: "Sets the search-engine page title and/or description of the home page or of one product, or hides/shows the page in search engines.",
      input: z
        .object({
          metaTitle: z.string().trim().min(1).max(70).optional(),
          metaDescription: z.string().trim().min(1).max(200).optional(),
          hideFromSearch: z.boolean().optional(),
          product,
          store,
        })
        .refine((v) => v.metaTitle !== undefined || v.metaDescription !== undefined || v.hideFromSearch !== undefined, "Say what to change: title, description or search visibility."),
      permission: "seo.manage",
      risk: "write",
      confirm: (i) => i.hideFromSearch === true,
      async preview(env, input) {
        const t = await target(env, input.store, input.product);
        return {
          title: "Hide this page from search engines?",
          lines: ["Search engines will be asked not to list this page.", ...(input.metaTitle ? [`Page title: ${q(input.metaTitle)}`] : []), ...(input.metaDescription ? [`Description: ${q(input.metaDescription)}`] : [])],
          target: `${t.label} of ${t.s.name}`,
          confirmLabel: "Hide from search",
          danger: true,
        };
      },
      async execute(env, input) {
        const t = await target(env, input.store, input.product);
        const m = await getSeoMeta(env.db, env.ctx, t.s.id, t.entityType, t.entityId);
        const robots = input.hideFromSearch === undefined ? (m?.robots ?? "index") : input.hideFromSearch ? "noindex" : "index";
        const saved = await upsertSeoMeta(env.db, env.ctx, t.s.id, {
          entityType: t.entityType,
          entityId: t.entityId,
          metaTitle: input.metaTitle ?? m?.metaTitle ?? "",
          metaDescription: input.metaDescription ?? m?.metaDescription ?? "",
          canonicalUrl: m?.canonicalUrl ?? null,
          robots,
          ogTitle: m?.ogTitle ?? "",
          ogDescription: m?.ogDescription ?? "",
          ogImageUrl: m?.ogImageUrl ?? null,
        });
        const rows = [
          ...(input.metaTitle !== undefined ? [{ label: "Page title", before: m?.metaTitle || "Automatic", after: saved.metaTitle }] : []),
          ...(input.metaDescription !== undefined ? [{ label: "Description", before: m?.metaDescription || "Automatic", after: saved.metaDescription }] : []),
          ...(input.hideFromSearch !== undefined ? [{ label: "Search engines", before: m?.robots === "noindex" ? "Hidden" : "Allowed", after: saved.robots === "noindex" ? "Hidden" : "Allowed" }] : []),
        ];
        return {
          status: "done",
          summary: `Done — search settings of ${t.label} are saved. Search engines pick up changes in their own time; I cannot promise rankings.`,
          cards: [{ kind: "change", title: "Search settings saved", rows, href: storeHref(t.s, "/seo"), hrefLabel: "Open search settings" }],
          data: { metaTitle: saved.metaTitle, metaDescription: saved.metaDescription, robots: saved.robots },
          target: { type: "seo_meta", id: saved.id, storeId: t.s.id },
        };
      },
    }),
  ],
};
