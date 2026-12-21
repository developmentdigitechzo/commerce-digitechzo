/**
 * WooCommerce REST API v3 adapter (read-only). Auth: HTTP Basic with the merchant's consumer key and
 * secret over https (WooCommerce's documented method for https sites). Only GET requests are made;
 * nothing is ever written to the merchant's store.
 */
import { ConnectorHttpError, safeGet, type SafeHttpOptions } from "../safe-http";
import type { ConnectionTestResult, ConnectorCredentials, PageRequest, PageResult, StoreConnector } from "../types";

export const WOO_PAGE_SIZE = { categories: 100, products: 50, variations: 100, orders: 50 } as const;

export class WooApiError extends Error {
  constructor(
    readonly kind: "auth" | "not_found" | "http" | "invalid_response",
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "WooApiError";
  }
}

/** Normalizes a merchant-typed store address to `https://host[/sub/path]` (no query, hash or trailing slash). */
export function normalizeSiteUrl(raw: string): string {
  const u = new URL(raw.trim());
  u.hash = "";
  u.search = "";
  const path = u.pathname.replace(/\/+$/, "").replace(/\/wp-json(\/.*)?$/i, "");
  return `${u.protocol}//${u.host}${path}`;
}

function authHeader(creds: ConnectorCredentials): string {
  return `Basic ${Buffer.from(`${creds.consumerKey}:${creds.consumerSecret}`, "utf8").toString("base64")}`;
}

function buildUrl(creds: ConnectorCredentials, path: string, query: Record<string, string | number>): URL {
  const url = new URL(`${creds.siteUrl}/wp-json/wc/v3/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  return url;
}

export async function wooGet(
  creds: ConnectorCredentials,
  path: string,
  query: Record<string, string | number>,
  http?: SafeHttpOptions,
): Promise<{ data: unknown; totalPages: number | null }> {
  const res = await safeGet(buildUrl(creds, path, query), {
    Authorization: authHeader(creds),
    Accept: "application/json",
    "User-Agent": "DigiTechzoCommerce-Connector/1.0",
  }, http);
  if (res.status === 401 || res.status === 403) {
    throw new WooApiError("auth", "WooCommerce rejected the keys, or they do not have Read permission.", res.status);
  }
  if (res.status === 404) throw new WooApiError("not_found", "No WooCommerce REST API was found at this address.", 404);
  if (res.status < 200 || res.status >= 300) throw new WooApiError("http", `WooCommerce answered with error ${res.status}.`, res.status);
  let data: unknown;
  try {
    data = JSON.parse(res.body.toString("utf8"));
  } catch {
    throw new WooApiError("invalid_response", "The store did not answer with WooCommerce data (not JSON).");
  }
  const tp = Number(res.headers["x-wp-totalpages"]);
  return { data, totalPages: Number.isFinite(tp) && tp >= 0 ? tp : null };
}

function pathFor(req: PageRequest): { path: string; perPage: number; query: Record<string, string | number> } {
  switch (req.phase) {
    case "categories":
      return { path: "products/categories", perPage: WOO_PAGE_SIZE.categories, query: { orderby: "id", order: "asc" } };
    case "products":
      return { path: "products", perPage: WOO_PAGE_SIZE.products, query: { orderby: "id", order: "asc" } };
    case "variations":
      if (!req.parentExternalId || !/^\d{1,20}$/.test(req.parentExternalId)) throw new WooApiError("invalid_response", "Invalid parent product id.");
      return { path: `products/${req.parentExternalId}/variations`, perPage: WOO_PAGE_SIZE.variations, query: { orderby: "id", order: "asc" } };
    case "orders": {
      const query: Record<string, string | number> = { orderby: "id", order: "asc" };
      if (req.createdAfter) query.after = req.createdAfter.toISOString().replace(/\.\d{3}Z$/, "");
      return { path: "orders", perPage: WOO_PAGE_SIZE.orders, query };
    }
  }
}

function describeHttpError(e: ConnectorHttpError): ConnectionTestResult {
  switch (e.code) {
    case "blocked_address":
      return { ok: false, reason: "blocked", message: "This address points to a private or reserved network, so we will not connect to it." };
    case "invalid_url":
      return { ok: false, reason: "invalid_url", message: e.message };
    case "redirect":
      return { ok: false, reason: "redirect", message: "The store redirected us elsewhere. Enter the exact https address your store uses (check www and the path)." };
    case "too_large":
      return { ok: false, reason: "invalid_response", message: "The store sent an unexpectedly large answer." };
    default:
      return { ok: false, reason: "unreachable", message: `We could not reach the store: ${e.message}` };
  }
}

export const wooConnector: StoreConnector = {
  provider: "woocommerce",

  async testConnection(creds, http) {
    try {
      const { data } = await wooGet(creds, "products", { per_page: 1 }, http);
      if (!Array.isArray(data)) {
        return { ok: false, reason: "invalid_response", message: "The store did not answer with WooCommerce product data." };
      }
    } catch (e) {
      if (e instanceof ConnectorHttpError) return describeHttpError(e);
      if (e instanceof WooApiError) {
        if (e.kind === "auth") return { ok: false, reason: "auth", message: e.message };
        if (e.kind === "not_found") return { ok: false, reason: "not_found", message: `${e.message} Check the address and that WooCommerce is active.` };
        return { ok: false, reason: e.kind === "invalid_response" ? "invalid_response" : "unreachable", message: e.message };
      }
      throw e;
    }
    // Store currency is best effort: older stores or restricted keys may not expose settings.
    let currency: string | null = null;
    try {
      const { data } = await wooGet(creds, "settings/general/woocommerce_currency", {}, { ...http, maxAttempts: 1 });
      const v = (data as { value?: unknown } | null)?.value;
      if (typeof v === "string" && /^[A-Z]{3}$/.test(v)) currency = v;
    } catch {
      currency = null;
    }
    return { ok: true, currency };
  },

  async fetchPage(creds, req, http) {
    const { path, perPage, query } = pathFor(req);
    const { data, totalPages } = await wooGet(creds, path, { ...query, per_page: perPage, page: req.page }, http);
    if (!Array.isArray(data)) throw new WooApiError("invalid_response", "The store answered with something other than a list.");
    const last = data.length < perPage || (totalPages !== null && req.page >= totalPages);
    return { items: data, last };
  },
};
