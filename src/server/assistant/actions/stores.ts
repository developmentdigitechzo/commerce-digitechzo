import { z } from "zod";
import { createNativeStore, getStore, listStores, loadPublishReadiness, nativeStoreChecklist, publishStore, unpublishStore } from "@/server/modules/stores";
import { countryOptions } from "@/lib/locale-options";
import { storeStatusMeta } from "@/lib/status";
import { defineAction, type ActionModule, type ActionEnv, type Store } from "../types";
import { q, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const statusLabel = (s: string) => (storeStatusMeta as Record<string, { label: string }>)[s]?.label ?? s;

/** "India", "in", "IN", "இந்தியா" -> country option. */
export function findCountry(input: string) {
  const t = input.normalize("NFKC").trim().toLowerCase();
  const alias: Record<string, string> = { "இந்தியா": "IN", india: "IN", bharat: "IN", uae: "AE", dubai: "AE", uk: "GB", britain: "GB", england: "GB", usa: "US", america: "US", "united states of america": "US", "இலங்கை": "LK", "சிங்கப்பூர்": "SG", "மலேசியா": "MY", ceylon: "LK" };
  const code = alias[t] ?? (t.length === 2 ? t.toUpperCase() : null);
  return countryOptions.find((c) => c.code === code) ?? countryOptions.find((c) => c.name.toLowerCase() === t) ?? null;
}

async function checklist(env: ActionEnv, s: Store) {
  await getStore(env.db, env.ctx, s.id); // authorizes + tenant scope before reading the facts
  const r = await loadPublishReadiness(env.db, env.ctx.tenantId, s.id);
  const items = nativeStoreChecklist(s, r.catalogReady, r);
  return { items, missing: items.filter((i) => i.required && i.state !== "complete") };
}

export const storeActions: ActionModule = {
  module: "stores",
  actions: [
    defineAction({
      name: "stores.list",
      title: "Listing your stores",
      description: "Lists the merchant's stores with their status.",
      input: z.object({}),
      permission: "store.read",
      risk: "read",
      async execute(env) {
        const all = await listStores(env.db, env.ctx);
        return {
          status: "done",
          summary: all.length === 0 ? "You do not have a store yet." : `You have ${all.length} store${all.length === 1 ? "" : "s"}.`,
          cards: [{ kind: "list", title: "Stores", empty: "No stores yet.", items: all.map((s) => ({ primary: s.name, secondary: `${s.mode === "native" ? "DigiTechzo store" : "Connected store"} · ${statusLabel(s.status)}`, href: storeHref(s) })) }],
          data: { stores: all.map((s) => ({ name: s.name, mode: s.mode, status: s.status })) },
          suggestions: all.length === 0 ? ["Create my store"] : undefined,
        };
      },
    }),
    defineAction({
      name: "store.create",
      title: "Creating your store",
      description: "Creates a new draft store on DigiTechzo. Needs a store name and a country; currency and time zone follow the country.",
      input: z.object({ name: z.string().trim().min(2).max(80), country: z.string().trim().min(2).max(60).describe("Country name or two-letter code, e.g. India or IN.") }),
      permission: "store.create",
      risk: "write",
      async execute(env, input) {
        const c = findCountry(input.country);
        if (!c) {
          return {
            status: "clarify",
            summary: `I can set up stores for: ${countryOptions.map((o) => o.name).join(", ")}. Which country is ${q(input.name)} in?`,
            remember: { input: { name: input.name }, missing: "country" },
            suggestions: ["India", "United Arab Emirates", "Singapore"],
          };
        }
        const s = await createNativeStore(env.db, env.ctx, { name: input.name, country: c.code, currency: c.currency, timezone: c.timezone });
        await env.onStoreCreated?.(s.id);
        return {
          status: "done",
          summary: `Done — your store ${q(s.name)} is created as a draft (${c.name}, ${c.currency}, ${c.timezone}). Nobody can see it until you publish it. Next: add your first product.`,
          cards: [{ kind: "facts", title: "Store created", rows: [{ label: "Name", value: s.name }, { label: "Country", value: c.name }, { label: "Currency", value: c.currency }, { label: "Status", value: statusLabel(s.status) }], href: storeHref(s), hrefLabel: "Open store" }],
          data: { name: s.name, country: c.code, currency: c.currency, status: s.status },
          target: { type: "store", id: s.id, storeId: s.id },
          suggestions: ["Add my first product", "Is my store ready to publish?"],
        };
      },
    }),
    defineAction({
      name: "store.publish_status",
      title: "Checking the setup checklist",
      description: "Shows the publish checklist: which setup steps are complete and which are still missing.",
      input: z.object({ store }),
      permission: "store.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const { items, missing } = await checklist(env, s);
        const live = s.status === "active";
        return {
          status: "done",
          summary: live
            ? `${s.name} is published and open to shoppers.`
            : missing.length === 0
              ? `${s.name} is ready to publish. Say "publish my store" when you want it live.`
              : `${s.name} is not ready to publish yet. Still missing: ${missing.map((m) => m.title).join(", ")}.`,
          cards: [{ kind: "checklist", title: "Setup checklist", items: items.map((i) => ({ label: i.title, state: i.state })), href: storeHref(s) }],
          data: { status: s.status, missing: missing.map((m) => m.key), ready: missing.length === 0 },
          target: { type: "store", id: s.id, storeId: s.id },
          suggestions: !live && missing.length === 0 ? ["Publish my store"] : undefined,
        };
      },
    }),
    defineAction({
      name: "store.publish",
      title: "Publishing your store",
      description: "Publishes the store so shoppers can open it and place orders. Only works when the setup checklist is complete. Always asks to confirm.",
      input: z.object({ store }),
      permission: "store.publish",
      risk: "destructive",
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        if (s.status === "active") return { status: "not_available", summary: `${s.name} is already published.` };
        const { missing } = await checklist(env, s);
        if (missing.length > 0) {
          return { status: "not_available", summary: `${s.name} cannot be published yet. Still missing: ${missing.map((m) => m.title).join(", ")}.`, suggestions: ["Show my setup checklist"] };
        }
        return {
          title: "Publish this store?",
          lines: ["Shoppers will be able to open the store and place real orders.", "You can unpublish it again at any time."],
          target: `Store ${q(s.name)}`,
          confirmLabel: "Publish store",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const updated = await publishStore(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `Done — ${q(updated.name)} is published and open to shoppers.`,
          cards: [{ kind: "change", title: "Store published", rows: [{ label: updated.name, before: statusLabel(s.status), after: statusLabel(updated.status) }], href: storeHref(s), hrefLabel: "Open store" }],
          data: { status: updated.status },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "store.unpublish",
      title: "Unpublishing your store",
      description: "Takes a published store offline: shoppers see 'not open yet' and cannot order. Always asks to confirm.",
      input: z.object({ store }),
      permission: "store.publish",
      risk: "destructive",
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        if (s.status !== "active") return { status: "not_available", summary: `${s.name} is not published, so there is nothing to take offline.` };
        return {
          title: "Take this store offline?",
          lines: ["Shoppers will see that the store is not open and cannot place orders.", "Existing orders are not affected. You can publish again later."],
          target: `Store ${q(s.name)}`,
          confirmLabel: "Unpublish store",
          danger: true,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const updated = await unpublishStore(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `Done — ${q(updated.name)} is offline. Shoppers cannot place orders until you publish it again.`,
          cards: [{ kind: "change", title: "Store unpublished", rows: [{ label: updated.name, before: statusLabel(s.status), after: statusLabel(updated.status) }], href: storeHref(s), hrefLabel: "Open store" }],
          data: { status: updated.status },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
  ],
};
