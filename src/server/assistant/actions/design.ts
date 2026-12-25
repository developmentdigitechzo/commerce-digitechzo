/**
 * Homepage design engine (Growth Studio). Every executor calls src/server/modules/home-design.ts, which
 * authorizes ("storefront.design" for drafts, "storefront.publish" for what shoppers see) and scopes by tenant.
 * Drafts are safe to change by chat; anything that changes the LIVE homepage asks for confirmation first.
 */
import { z } from "zod";
import { listPacks, suggestPack } from "@/lib/design/registry";
import { SECTION_TYPES, type HomeConfig, type SectionType } from "@/lib/design/types";
import { getBrandProfile } from "@/server/modules/brand-profile";
import { composeHomeDraft, getHomeDesignAdminView, publishHome, rollbackHome, saveHomeDraft } from "@/server/modules/home-design";
import { defineAction, type ActionModule } from "../types";
import { clarify, notAvailable, q, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const section = z.enum(SECTION_TYPES);
const label = (k: SectionType) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const describe = (c: HomeConfig) => c.sections.map((s) => `${label(s.key)}${s.visible ? "" : " (hidden)"}`).join(" → ");
const packNames = () => listPacks().map((p) => p.name).join(", ");

function findPack(name: string | undefined) {
  if (!name) return null;
  const w = name.toLowerCase().trim();
  return listPacks().find((p) => p.id.toLowerCase() === w || p.name.toLowerCase() === w) ?? listPacks().find((p) => p.name.toLowerCase().includes(w) || p.id.toLowerCase().includes(w)) ?? null;
}

export const designActions: ActionModule = {
  module: "design",
  actions: [
    defineAction({
      name: "design.status",
      title: "Checking your homepage design",
      description: "Shows the homepage design: design pack, sections in order, whether a draft exists, which version is live and whether there are unpublished changes.",
      input: z.object({ store }),
      permission: "storefront.design",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        const live = v.published ? `Version ${v.published.version} is live` : "Nothing is published yet";
        const summary = !v.draft
          ? `${s.name} has no homepage design draft yet. ${live}. Say "create a homepage design" and I will compose one from your products. Design packs: ${packNames()}.`
          : `${s.name} uses the ${v.pack?.name ?? "selected"} design pack. ${live}${v.unpublishedChanges ? ", and the draft has changes that are not live" : ""}. Sections: ${describe(v.draft)}.`;
        return {
          status: "done",
          summary,
          cards: [
            {
              kind: "facts",
              title: "Homepage design",
              rows: [
                { label: "Design pack", value: v.pack?.name ?? "No draft yet" },
                { label: "Live version", value: v.published ? `Version ${v.published.version}` : "Not published" },
                { label: "Draft", value: !v.draft ? "None" : v.unpublishedChanges ? "Has unpublished changes" : "Same as live" },
                ...(v.draft ? [{ label: "Sections", value: describe(v.draft) }] : []),
              ],
              href: storeHref(s, "/design"),
              hrefLabel: "Open homepage design",
            },
          ],
          data: { hasDraft: v.hasDraft, pack: v.pack?.id ?? null, liveVersion: v.published?.version ?? null, unpublishedChanges: v.unpublishedChanges, sections: v.draft?.sections.map((x) => ({ key: x.key, visible: x.visible })) ?? [], packs: listPacks().map((p) => ({ id: p.id, name: p.name })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "design.compose",
      title: "Composing a homepage design",
      description: `Creates the homepage DRAFT automatically from the store's real products and categories using a design pack (${listPacks().map((p) => `${p.id}: ${p.name}`).join("; ")}). Omit the pack to use the one that suits the store's industry. Shoppers see nothing until the draft is published. Replacing an existing draft asks to confirm.`,
      input: z.object({ store, pack: z.string().trim().max(60).optional().describe("Design pack id or name.") }),
      permission: "storefront.design",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        if (input.pack && !findPack(input.pack)) return { status: "clarify", summary: `I do not have a design pack called ${q(input.pack)}. Available: ${packNames()}.` };
        const pack = findPack(input.pack) ?? suggestPack((await getBrandProfile(env.db, env.ctx, s.id)).content.industry) ?? listPacks().find((p) => p.id === v.pack?.id) ?? listPacks()[listPacks().length - 1]!;
        return {
          title: v.hasDraft ? "Replace the homepage draft?" : "Create a homepage draft?",
          lines: [
            `Design pack: ${pack.name}.`,
            v.hasDraft ? "Your current draft, including text you edited, will be replaced by a freshly composed one." : "Sections are filled from your real products and categories.",
            "Shoppers see no change until you publish the draft.",
          ],
          target: `Homepage draft of ${q(s.name)}`,
          confirmLabel: v.hasDraft ? "Replace draft" : "Create draft",
          danger: v.hasDraft,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        if (input.pack && !findPack(input.pack)) clarify(`I do not have a design pack called ${q(input.pack)}. Available: ${packNames()}.`);
        const pack = findPack(input.pack) ?? suggestPack((await getBrandProfile(env.db, env.ctx, s.id)).content.industry) ?? listPacks().find((p) => p.id === v.pack?.id) ?? listPacks()[listPacks().length - 1]!;
        const config = await composeHomeDraft(env.db, env.ctx, s.id, pack.id);
        return {
          status: "done",
          summary: `Done — I composed a homepage draft for ${q(s.name)} with the ${pack.name} pack. It is a draft: shoppers see it only after you publish. Sections: ${describe(config)}.`,
          cards: [{ kind: "link", title: "Homepage draft ready", href: storeHref(s, "/design"), label: "Open homepage design" }],
          data: { pack: pack.id, sections: config.sections.map((x) => ({ key: x.key, visible: x.visible })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "design.sections",
      title: "Updating homepage sections",
      description: `Changes the homepage DRAFT: hide or show sections, or move sections to the top in a given order. Section keys: ${SECTION_TYPES.join(", ")}. Shoppers see the change only after the draft is published.`,
      input: z
        .object({
          store,
          hide: z.array(section).max(SECTION_TYPES.length).optional(),
          show: z.array(section).max(SECTION_TYPES.length).optional(),
          order: z.array(section).max(SECTION_TYPES.length).optional().describe("Sections in the wanted order; unlisted ones keep their relative order after these."),
        })
        .refine((v) => v.hide?.length || v.show?.length || v.order?.length, "Say which sections to hide, show or move."),
      permission: "storefront.design",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        if (!v.draft) return notAvailable(`${s.name} has no homepage design draft yet. Say "create a homepage design" first.`, ["Create a homepage design"]);
        const present = new Set(v.draft.sections.map((x) => x.key));
        const unknown = [...(input.hide ?? []), ...(input.show ?? []), ...(input.order ?? [])].filter((k) => !present.has(k));
        if (unknown.length > 0) clarify(`This design does not have: ${[...new Set(unknown)].map(label).join(", ")}. It has: ${v.draft.sections.map((x) => label(x.key)).join(", ")}.`);
        let sections = v.draft.sections.map((x) => ({ ...x, visible: input.hide?.includes(x.key) ? false : input.show?.includes(x.key) ? true : x.visible }));
        if (input.order?.length) {
          const first = [...new Set(input.order)];
          sections = [...first.map((k) => sections.find((x) => x.key === k)!), ...sections.filter((x) => !first.includes(x.key))];
        }
        const before = describe(v.draft);
        const saved = await saveHomeDraft(env.db, env.ctx, s.id, { ...v.draft, sections });
        const after = describe(saved);
        if (after === before) return { status: "done", summary: `Nothing to change — the homepage draft already looks like that: ${after}.`, target: { type: "store", id: s.id, storeId: s.id } };
        return {
          status: "done",
          summary: `Done — the homepage draft of ${q(s.name)} is now: ${after}. This is the draft; say "publish my homepage design" to show it to shoppers.`,
          cards: [{ kind: "change", title: "Homepage draft sections", rows: [{ label: "Order", before, after }], href: storeHref(s, "/design"), hrefLabel: "Open homepage design" }],
          data: { sections: saved.sections.map((x) => ({ key: x.key, visible: x.visible })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "design.publish",
      title: "Publishing your homepage design",
      description: "Makes the saved homepage draft live for shoppers as a new version. Always asks to confirm.",
      input: z.object({ store }),
      permission: "storefront.publish",
      risk: "destructive",
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        if (!v.draft) return { status: "not_available", summary: `${s.name} has no homepage design draft to publish. Say "create a homepage design" first.`, suggestions: ["Create a homepage design"] };
        if (!v.unpublishedChanges) return { status: "not_available", summary: "The draft is the same as what is already live. Nothing new to publish." };
        return {
          title: "Publish the homepage design?",
          lines: [`Shoppers will see: ${describe(v.draft)}.`, v.published ? `This replaces live version ${v.published.version}. You can restore an earlier version later.` : "This is the first published homepage design."],
          target: `Live homepage of ${q(s.name)}`,
          confirmLabel: "Publish design",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const r = await publishHome(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `Done — homepage design version ${r.version} is live for ${q(s.name)}.`,
          cards: [{ kind: "link", title: `Version ${r.version} is live`, href: storeHref(s, "/design"), label: "Open homepage design" }],
          data: { version: r.version },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "design.rollback",
      title: "Restoring an earlier homepage design",
      description: "Restores an earlier published homepage version as the new live version (history is kept). Always asks to confirm.",
      input: z.object({ store, version: z.number().int().min(1).max(100000).optional().describe("Version number to restore. Omit for the version before the live one.") }),
      permission: "storefront.publish",
      risk: "destructive",
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        const target = pickVersion(v.versions, input.version);
        if (typeof target === "string") return { status: "not_available", summary: target };
        return {
          title: `Restore homepage version ${target}?`,
          lines: [`Version ${target} becomes live again as a new version, replacing version ${v.published?.version}.`, "Your current draft is reset to the restored version."],
          target: `Live homepage of ${q(s.name)}`,
          confirmLabel: "Restore version",
          danger: true,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const v = await getHomeDesignAdminView(env.db, env.ctx, s.id);
        const target = pickVersion(v.versions, input.version);
        if (typeof target === "string") return notAvailable(target);
        const r = await rollbackHome(env.db, env.ctx, s.id, target);
        return {
          status: "done",
          summary: `Done — homepage version ${target} is restored and live as version ${r.version}.`,
          cards: [{ kind: "link", title: `Version ${r.version} is live`, href: storeHref(s, "/design"), label: "Open homepage design" }],
          data: { version: r.version, restoredFrom: target },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
  ],
};

function pickVersion(versions: { version: number; isLive: boolean }[], wanted: number | undefined): number | string {
  if (versions.length < 2) return "There is no earlier homepage version to restore.";
  if (wanted !== undefined) {
    const hit = versions.find((x) => x.version === wanted);
    if (!hit) return `Version ${wanted} does not exist. Versions: ${versions.map((x) => x.version).sort((a, b) => a - b).join(", ")}.`;
    if (hit.isLive) return `Version ${wanted} is already live.`;
    return wanted;
  }
  const live = versions.find((x) => x.isLive)?.version ?? Infinity;
  const earlier = versions.map((x) => x.version).filter((n) => n < live).sort((a, b) => b - a)[0];
  return earlier ?? "There is no earlier homepage version to restore.";
}
