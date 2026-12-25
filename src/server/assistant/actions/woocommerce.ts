/**
 * WooCommerce connector. Executors call src/server/modules/woocommerce.ts only. Credentials (REST keys,
 * webhook secret) are NEVER handled in chat: connecting, rotating and disconnecting stay on the store's
 * Integration page. The assistant reports status and starts a (read-only) import.
 */
import { z } from "zod";
import { getWooOverview, startWooImport } from "@/server/modules/woocommerce";
import { DomainError } from "@/server/modules/errors";
import { defineAction, type ActionEnv, type ActionModule } from "../types";
import { notAvailable, q, resolveStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const IMPORT_LABEL: Record<string, string> = { queued: "Queued", in_progress: "Running", waiting_external: "Waiting for the store to respond", paused: "Paused", completed: "Finished", partially_completed: "Finished with some problems", needs_attention: "Needs attention", failed: "Failed", cancelled: "Cancelled" };

async function wooStore(env: ActionEnv, name?: string) {
  const s = await resolveStore(env, name);
  if (s.platform !== "woocommerce") return notAvailable(`${s.name} is not a WooCommerce store. Connect one from "Connect existing store" on the Stores page.`);
  return s;
}

export const wooActions: ActionModule = {
  module: "woocommerce",
  actions: [
    defineAction({
      name: "woocommerce.status",
      title: "Checking your WooCommerce connection",
      description: "Shows the WooCommerce connection status, the last connection test, the latest import and how many products and orders were imported (read only).",
      input: z.object({ store }),
      permission: "integration.read",
      risk: "read",
      async execute(env, input) {
        const s = await wooStore(env, input.store);
        const o = await getWooOverview(env.db, env.ctx, s.id);
        const imp = o.latestImport;
        const c = o.mirrorCounts;
        const test = !o.connection?.lastTestAt ? "Not tested yet" : o.connection.lastTestOk ? "Last test passed" : "Last test failed";
        return {
          status: "done",
          summary: `${s.name}: connection is ${o.integration.status.replace(/_/g, " ")}. ${test}. ${imp ? `Latest import: ${IMPORT_LABEL[imp.status] ?? imp.status}.` : "No import has been run yet."} Imported so far: ${c.products} products, ${c.orders} orders.`,
          cards: [
            {
              kind: "facts",
              title: "WooCommerce",
              rows: [
                { label: "Connection", value: o.integration.status.replace(/_/g, " ") },
                { label: "API keys", value: o.credentials.hasRestKeys ? "Saved" : "Not saved" },
                { label: "Connection test", value: test },
                { label: "Latest import", value: imp ? (IMPORT_LABEL[imp.status] ?? imp.status) : "None yet" },
                { label: "Imported", value: `${c.products} products · ${c.variations} variations · ${c.categories} categories · ${c.orders} orders` },
              ],
              href: storeHref(s, "/integration"),
              hrefLabel: "Open integration",
            },
          ],
          // Site URL, key hints and error text stay out of model-visible data.
          data: { status: o.integration.status, hasKeys: o.credentials.hasRestKeys, lastTestOk: o.connection?.lastTestOk ?? null, latestImport: imp?.status ?? null, counts: c },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "woocommerce.import",
      title: "Starting a WooCommerce import",
      description: "Starts importing products, categories and recent orders from the connected WooCommerce store into a read-only copy. Nothing is changed on the WooCommerce site. The import runs in the background.",
      input: z.object({ store }),
      permission: "connector.sync",
      risk: "write",
      async execute(env, input) {
        const s = await wooStore(env, input.store);
        let op;
        try {
          op = await startWooImport(env.db, env.ctx, s.id);
        } catch (e) {
          if (e instanceof DomainError && (e.code === "conflict" || e.code === "validation" || e.code === "unavailable")) return { status: "not_available", summary: `The import was not started. ${e.message}` };
          throw e;
        }
        return {
          // Truthful: accepted and queued, not finished.
          status: "done",
          summary: `The import for ${q(s.name)} is ${op.status === "in_progress" ? "running" : "queued"} — it is not finished yet. Nothing changes on your WooCommerce site. Ask "WooCommerce status" to see progress.`,
          cards: [{ kind: "link", title: "Import started", href: storeHref(s, "/integration"), label: "Open integration" }],
          data: { importStatus: op.status },
          target: { type: "operation", id: op.id, storeId: s.id },
        };
      },
    }),
  ],
};
