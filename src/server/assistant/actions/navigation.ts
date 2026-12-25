import { z } from "zod";
import { listStores } from "@/server/modules/stores";
import { defineAction, type ActionModule, type AnyAction } from "../types";
import { notAvailable } from "./helpers";

/** Screens that exist today. `store: true` means the link is inside the active store. */
export const DESTINATIONS = {
  overview: { label: "Overview", path: "/app", store: false },
  stores: { label: "Stores", path: "/app/stores", store: false },
  add_store: { label: "Add a store", path: "/app/onboarding", store: false },
  developers: { label: "Developer Center", path: "/app/developers", store: false },
  ai_settings: { label: "AI provider settings", path: "/app/settings/ai", store: false },
  assistant: { label: "Assistant", path: "/app/assistant", store: false },
  store: { label: "Store home", path: "", store: true },
  orders: { label: "Orders", path: "/orders", store: true },
  products: { label: "Products", path: "/products", store: true },
  new_product: { label: "Add a product", path: "/products/new", store: true },
  checkout_settings: { label: "Checkout settings", path: "/settings", store: true },
  brand: { label: "Brand profile", path: "/brand", store: true },
  storefront: { label: "Storefront design", path: "/storefront", store: true },
  preview: { label: "Storefront preview", path: "/preview", store: true },
  seo: { label: "Search settings", path: "/seo", store: true },
  domains: { label: "Domains", path: "/domains", store: true },
  template: { label: "Template", path: "/template", store: true },
} as const;
export type Destination = keyof typeof DESTINATIONS;
const DEST_KEYS = Object.keys(DESTINATIONS) as [Destination, ...Destination[]];

/** Built lazily so the help text always lists what is really registered. */
export function navigationActions(all: () => AnyAction[]): ActionModule {
  return {
    module: "navigation",
    actions: [
      defineAction({
        name: "navigate",
        title: "Finding the screen",
        description: `Returns a link to an admin screen: ${DEST_KEYS.join(", ")}.`,
        input: z.object({ destination: z.enum(DEST_KEYS) }),
        permission: "assistant.use",
        risk: "read",
        async execute(env, input) {
          const d = DESTINATIONS[input.destination];
          let href: string = d.path;
          if (d.store) {
            const stores = await listStores(env.db, env.ctx);
            const s = stores.find((x) => x.id === env.activeStoreId) ?? (stores.length === 1 ? stores[0] : undefined);
            if (!s) return notAvailable(stores.length === 0 ? "You do not have a store yet. Say \"create my store\" first." : "Pick a store in the store switcher at the top first, then ask again.", stores.length === 0 ? ["Create my store"] : undefined);
            href = `/app/stores/${s.id}${d.path}`;
          }
          return { status: "done", summary: `Here is ${d.label}.`, cards: [{ kind: "link", title: d.label, href, label: `Open ${d.label}` }], data: { destination: input.destination } };
        },
      }),
      defineAction({
        name: "help",
        title: "Listing what I can do",
        description: "Explains what the assistant can do today.",
        input: z.object({}),
        permission: "assistant.use",
        risk: "read",
        async execute() {
          const names = all().filter((a) => a.name !== "help");
          return {
            status: "done",
            summary:
              "I can do these by chat or voice note: tell you today's orders, list or find orders, show low stock, add a product, change a price, update stock, archive a product, create categories, change brand colours and voice, change the storefront theme, tagline and homepage sections, edit search titles, change checkout settings, create a store, check the publish checklist and publish or unpublish. For anything that changes money or takes something offline I ask you to confirm first.",
            cards: [{ kind: "list", title: "What I can do today", items: names.map((a) => ({ primary: a.title, secondary: a.description.split(". ")[0] })).slice(0, 40) }],
            suggestions: ["How many orders today?", "Add a product", "Show low stock"],
          };
        },
      }),
    ],
  };
}
