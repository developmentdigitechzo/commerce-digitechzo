import { z } from "zod";
import { getBrandProfile, upsertBrandProfile } from "@/server/modules/brand-profile";
import { BRAND_VOICES, LIMITS } from "@/lib/brand-profile";
import { colourToHex } from "@/lib/colour-names";
import { THEME_PRESETS } from "@/lib/storefront-themes";
import { defineAction, type ActionModule } from "../types";
import { clarify, q, resolveStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const presetNames = Object.values(THEME_PRESETS).map((p) => p.label).join(", ");

export const brandActions: ActionModule = {
  module: "brand",
  actions: [
    defineAction({
      name: "brand.read",
      title: "Reading the brand profile",
      description: "Shows the saved brand profile: brand name, voice, brand colours.",
      input: z.object({ store }),
      permission: "brand.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveStore(env, input.store);
        const b = await getBrandProfile(env.db, env.ctx, s.id);
        const c = b.content;
        return {
          status: "done",
          summary: b.saved ? `Here is the brand profile of ${s.name}.` : `${s.name} has no brand profile saved yet.`,
          cards: [
            { kind: "facts", title: "Brand profile", rows: [{ label: "Brand name", value: c.brandName || "Not set" }, { label: "Voice", value: c.voice ?? "Not set" }, { label: "Colours", value: c.brandColours.join(", ") || "Not set" }], href: storeHref(s, "/brand"), hrefLabel: "Open brand profile" },
            ...(c.brandColours.length ? [{ kind: "colours" as const, title: "Brand colours", before: [], after: c.brandColours }] : []),
          ],
          data: { saved: b.saved, brandName: c.brandName, voice: c.voice, brandColours: c.brandColours },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "brand.update",
      title: "Updating the brand profile",
      description:
        "Changes the brand profile: brand colours (colour names or #rrggbb; replace the list or add to it), brand voice, brand name. Use this for 'change my brand/logo/site colour'.",
      input: z
        .object({
          colours: z.array(z.string().trim().min(1).max(30)).min(1).max(LIMITS.colours).optional().describe("Colour names (maroon, navy) or hex codes (#800000)."),
          colourMode: z.enum(["replace", "add"]).default("replace"),
          voice: z.enum(BRAND_VOICES).optional(),
          brandName: z.string().trim().min(1).max(LIMITS.brandName).optional(),
          store,
        })
        .refine((v) => v.colours || v.voice || v.brandName, "Say what to change: colours, voice or brand name."),
      permission: "brand.manage",
      risk: "write",
      async execute(env, input) {
        const s = await resolveStore(env, input.store);
        const current = await getBrandProfile(env.db, env.ctx, s.id);
        const before = current.content;
        let colours = before.brandColours;
        if (input.colours) {
          const hex: string[] = [];
          for (const c of input.colours) {
            const h = colourToHex(c);
            if (!h) return clarify(`I do not know the colour ${q(c)}. Send a common colour name (maroon, navy, gold) or a hex code like #800000.`);
            hex.push(h);
          }
          colours = Array.from(new Set(input.colourMode === "add" ? [...before.brandColours, ...hex] : hex));
          if (colours.length > LIMITS.colours) return clarify(`A brand profile keeps at most ${LIMITS.colours} colours. Tell me which ones to keep.`);
        }
        const res = await upsertBrandProfile(env.db, env.ctx, s.id, {
          ...before,
          brandColours: colours,
          voice: input.voice ?? before.voice,
          brandName: input.brandName ?? before.brandName,
          expectedVersion: current.version,
        });
        if (!res.changed) return { status: "done", summary: "That is already what is saved in the brand profile. Nothing changed.", target: { type: "store", id: s.id, storeId: s.id } };
        const parts: string[] = [];
        if (input.colours) parts.push(`brand colour${colours.length === 1 ? "" : "s"} set to ${colours.join(", ")}`);
        if (input.voice) parts.push(`voice set to ${input.voice}`);
        if (input.brandName) parts.push(`brand name set to ${q(input.brandName)}`);
        // Truthful scope: the brand profile does not repaint the storefront. Say so instead of implying it did.
        const colourNote = input.colours
          ? ` This is saved in your brand profile (version ${res.version}). Your storefront's colours come from its theme (${presetNames}); say "change theme to …" to change how the site looks.`
          : ` Saved as version ${res.version}.`;
        return {
          status: "done",
          summary: `Done — ${parts.join("; ")}.${colourNote}`,
          cards: [
            ...(input.colours ? [{ kind: "colours" as const, title: "Brand colours", before: before.brandColours, after: colours, note: "Saved in the brand profile.", href: storeHref(s, "/brand") }] : []),
            ...(input.voice || input.brandName
              ? [{ kind: "change" as const, title: "Brand profile", rows: [...(input.voice ? [{ label: "Voice", before: before.voice ?? "Not set", after: input.voice }] : []), ...(input.brandName ? [{ label: "Brand name", before: before.brandName || "Not set", after: input.brandName }] : [])], href: storeHref(s, "/brand"), hrefLabel: "Open brand profile" }]
              : []),
          ],
          data: { version: res.version, changedFields: res.changedFields, brandColours: colours },
          target: { type: "brand_profile", id: s.id, storeId: s.id },
          suggestions: input.colours ? ["Show my storefront theme"] : undefined,
        };
      },
    }),
  ],
};
