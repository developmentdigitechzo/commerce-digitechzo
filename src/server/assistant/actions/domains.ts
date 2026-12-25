import { z } from "zod";
import { listDomains } from "@/server/modules/domains";
import { domainHealth } from "@/lib/domain-health";
import { defineAction, type ActionModule } from "../types";
import { resolveNativeStore, storeHref } from "./helpers";

export const domainActions: ActionModule = {
  module: "domains",
  actions: [
    defineAction({
      name: "domains.list",
      title: "Checking your domains",
      description: "Lists the store's web addresses and the DNS status of each custom domain (read only).",
      input: z.object({ store: z.string().trim().max(80).optional() }),
      permission: "domain.manage",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const d = await listDomains(env.db, env.ctx, s.id);
        const items = [
          ...(d.platformHost ? [{ primary: d.platformHost, secondary: d.platformIsPrimary ? "DigiTechzo address · main address" : "DigiTechzo address" }] : []),
          ...d.domains.map((x) => ({ primary: x.hostname, secondary: domainHealth(x).label })),
        ];
        return {
          status: "done",
          summary: d.domains.length === 0 ? `${s.name} has no custom domain yet. Adding one and checking DNS is done on the Domains page.` : `${s.name} has ${d.domains.length} custom domain${d.domains.length === 1 ? "" : "s"}.`,
          cards: [{ kind: "list", title: "Web addresses", empty: "No address configured.", items, href: storeHref(s, "/domains"), hrefLabel: "Open domains" }],
          data: { domains: d.domains.map((x) => ({ hostname: x.hostname, dnsStatus: x.dnsStatus, sslStatus: x.sslStatus })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
  ],
};
