/**
 * Plain-language status labels for platform connectors (WooCommerce). The generic integration labels talk
 * about "events"; a connector is proven by a connection test instead, so a few labels differ.
 */
import { integrationStatusMeta, type StatusMeta } from "./status";

type IntegrationStatusKey = keyof typeof integrationStatusMeta;

const wooOverrides: Partial<Record<IntegrationStatusKey, StatusMeta>> = {
  authorization_pending: { label: "Keys needed", tone: "warning", icon: "clock", hint: "Save your WooCommerce REST API keys." },
  validating: { label: "Not tested yet", tone: "warning", icon: "clock", hint: "Keys are saved but not yet tested. Run Test connection." },
  connected: { label: "Connected", tone: "success", icon: "check", hint: "The last connection test with your WooCommerce store passed." },
  attention_required: { label: "Action required", tone: "warning", icon: "alert", hint: "The last connection test failed or the keys were removed." },
  disconnected: { label: "Disconnected", tone: "danger", icon: "unplug", hint: "Keys deleted, imports stopped and webhooks refused. Save new keys to reconnect." },
};

export function wooStatusMeta(status: IntegrationStatusKey): StatusMeta {
  return wooOverrides[status] ?? integrationStatusMeta[status];
}

export const IMPORT_PHASE_LABEL: Record<string, string> = {
  categories: "Categories",
  products: "Products",
  variations: "Product variations",
  orders: "Recent orders",
  done: "Finished",
};
