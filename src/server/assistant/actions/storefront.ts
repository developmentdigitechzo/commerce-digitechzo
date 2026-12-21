import { z } from "zod";
import { getStorefrontAdminView, updateStorefrontTheme } from "@/server/modules/storefront-admin";
import { SECTION_KEYS, SECTION_LABELS, THEME_PRESET_KEYS, THEME_PRESETS, type SectionConfig } from "@/lib/storefront-themes";
import { defineAction, type ActionModule } from "../types";
import { resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const section = z.enum(SECTION_KEYS);
const label = (k: SectionConfig["key"]) => SECTION_LABELS[k].label;
const describe = (list: SectionConfig[]) => list.map((x) => `${label(x.key)}${x.visible ? "" : " (hidden)"}`).join(" → ");

export const storefrontActions: ActionModule = {
  module: "storefront",
  actions: [
    defineAction({
      name: "storefront.read",
      title: "Reading the storefront design",
      description: "Shows the storefront theme, tagline, announcement and the homepage sections in order.",
      input: z.object({ store }),
      permission: "storefront.manage",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getStorefrontAdminView(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `${s.name} uses the ${THEME_PRESETS[v.theme.preset].label} theme. Homepage sections: ${describe(v.theme.sections)}.`,
          cards: [
            {
              kind: "facts",
              title: "Storefront design",
              rows: [
                { label: "Theme", value: THEME_PRESETS[v.theme.preset].label },
                { label: "Tagline", value: v.theme.tagline || "Not set" },
                { label: "Announcement", value: v.theme.announcement || "Not set" },
                { label: "Sections", value: describe(v.theme.sections) },
              ],
              href: storeHref(s, "/storefront"),
              hrefLabel: "Open storefront settings",
            },
          ],
          data: { preset: v.theme.preset, availablePresets: THEME_PRESET_KEYS, sections: v.theme.sections },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "storefront.update",
      title: "Updating the storefront design",
      description:
        `Changes the storefront: theme preset (${THEME_PRESET_KEYS.join(", ")}), tagline, announcement bar text, hide or show homepage sections (${SECTION_KEYS.join(", ")}), put sections in a given order, or shuffle their order.`,
      input: z
        .object({
          preset: z.enum(THEME_PRESET_KEYS).optional(),
          tagline: z.string().trim().max(120).optional(),
          announcement: z.string().trim().max(160).optional(),
          hide: z.array(section).max(SECTION_KEYS.length).optional(),
          show: z.array(section).max(SECTION_KEYS.length).optional(),
          order: z.array(section).max(SECTION_KEYS.length).optional().describe("Sections in the wanted order; unlisted ones keep their relative order after these."),
          shuffle: z.boolean().optional(),
          store,
        })
        .refine((v) => v.preset || v.tagline !== undefined || v.announcement !== undefined || v.hide?.length || v.show?.length || v.order?.length || v.shuffle, "Say what to change."),
      permission: "storefront.manage",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getStorefrontAdminView(env.db, env.ctx, s.id);
        const before = v.theme;
        let sections = before.sections.map((x) => ({ ...x }));
        if (input.order?.length) {
          const first = input.order.filter((k, i, a) => a.indexOf(k) === i);
          sections = [...first.map((k) => sections.find((x) => x.key === k)!), ...sections.filter((x) => !first.includes(x.key))];
        }
        if (input.shuffle && sections.length > 1) {
          // Rotate by one: always a different order, and repeatable to reason about.
          sections = [...sections.slice(1), sections[0]!];
        }
        for (const k of input.hide ?? []) sections = sections.map((x) => (x.key === k ? { ...x, visible: false } : x));
        for (const k of input.show ?? []) sections = sections.map((x) => (x.key === k ? { ...x, visible: true } : x));
        const next = {
          preset: input.preset ?? before.preset,
          tagline: input.tagline ?? before.tagline,
          announcement: input.announcement ?? before.announcement,
          sections,
        };
        const rows: { label: string; before: string; after: string }[] = [];
        if (next.preset !== before.preset) rows.push({ label: "Theme", before: THEME_PRESETS[before.preset].label, after: THEME_PRESETS[next.preset].label });
        if (next.tagline !== before.tagline) rows.push({ label: "Tagline", before: before.tagline || "Not set", after: next.tagline || "Removed" });
        if (next.announcement !== before.announcement) rows.push({ label: "Announcement", before: before.announcement || "Not set", after: next.announcement || "Removed" });
        if (JSON.stringify(sections) !== JSON.stringify(before.sections)) rows.push({ label: "Homepage sections", before: describe(before.sections), after: describe(sections) });
        if (rows.length === 0) return { status: "done", summary: "The storefront already looks like that. Nothing changed.", target: { type: "store", id: s.id, storeId: s.id } };
        await updateStorefrontTheme(env.db, env.ctx, s.id, next);
        return {
          status: "done",
          summary: `Done — ${rows.map((r) => `${r.label.toLowerCase()}: ${r.after}`).join("; ")}.${s.status === "active" ? " Shoppers see this now." : " Shoppers will see it once the store is published."}`,
          cards: [{ kind: "change", title: "Storefront updated", rows, href: storeHref(s, "/preview"), hrefLabel: "Preview storefront" }],
          data: { preset: next.preset, sections },
          target: { type: "store_theme", id: s.id, storeId: s.id },
        };
      },
    }),
  ],
};
