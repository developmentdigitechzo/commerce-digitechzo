/**
 * Store connector contract. WooCommerce is the first implementation; Shopify and other platforms plug in
 * behind the same shape so the service layer (credentials, import job, webhooks, UI) stays the same.
 * Connectors are pure adapters: they never touch the database, never log secrets and only talk to the
 * network through `safeGet` (SSRF guard, timeouts, size caps, bounded retries).
 */
import type { SafeHttpOptions } from "./safe-http";

export interface ConnectorCredentials {
  /** Normalized https origin (+ optional sub-path) of the merchant's store. */
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

export type ConnectionFailureReason =
  | "auth" // keys rejected or missing read permission
  | "not_found" // no store API at this address
  | "blocked" // private / reserved network address
  | "invalid_url"
  | "redirect"
  | "unreachable" // DNS, timeout, network, 5xx after retries
  | "invalid_response";

export type ConnectionTestResult =
  | { ok: true; currency: string | null }
  | { ok: false; reason: ConnectionFailureReason; message: string };

export type ImportPhase = "categories" | "products" | "variations" | "orders";

export interface PageRequest {
  phase: ImportPhase;
  page: number;
  /** Variations only: the parent product's external id. */
  parentExternalId?: string;
  /** Orders only: only orders created after this instant. */
  createdAfter?: Date;
}

export interface PageResult {
  items: unknown[];
  /** True when there is no further page for this request. */
  last: boolean;
}

export interface StoreConnector {
  readonly provider: "woocommerce";
  testConnection(creds: ConnectorCredentials, http?: SafeHttpOptions): Promise<ConnectionTestResult>;
  fetchPage(creds: ConnectorCredentials, req: PageRequest, http?: SafeHttpOptions): Promise<PageResult>;
}
