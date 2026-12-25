/**
 * Plain-language lines for the merchant Activity page (pure; safe for server and client code).
 *
 * SECRETS: `audit_logs.summary` is free-form JSON written by many modules. It must never be rendered as it is
 * stored. This file is the allow-list: only the keys named in `SAFE_KEYS` are ever read, only as short strings,
 * numbers or booleans, and rows flagged sensitive show their sentence without any detail. Keys such as key
 * prefixes or hints, tokens, secrets, idempotency keys, conversation ids, e-mail domains, free text notes and
 * contact data are not in the list and therefore can never appear.
 * An action this file does not know is shown by its raw action name (no summary at all).
 */
import { formatMinor } from "./money";

export const SAFE_KEYS = [
  "orderNumber", "invoiceNumber", "from", "to", "status", "statusFrom", "statusTo", "role", "slug", "sku", "count", "items", "lines", "hostname",
  "outcome", "code", "amountMinor", "totalMinor", "currency", "paymentMethod", "shippingMethod", "limitKey", "report", "rows", "version", "packId",
  "provider", "preset", "delta", "onHandAfter", "country", "label", "published", "full", "discountMinor",
] as const;
const SAFE = new Set<string>(SAFE_KEYS);

type Detail = Record<string, string | number | boolean | null>;

/** Only allow-listed keys, only short primitives. Everything else is dropped. */
export function safeDetail(summary: unknown): Detail {
  const out: Detail = {};
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return out;
  for (const [k, v] of Object.entries(summary as Record<string, unknown>)) {
    if (!SAFE.has(k)) continue;
    if (typeof v === "string") out[k] = v.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 80);
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
  }
  return out;
}

const STATUS_WORD: Record<string, string> = { placed: "Placed", confirmed: "Confirmed", packed: "Packed", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", active: "Active", draft: "Draft", archived: "Archived" };
const word = (v: unknown) => (typeof v === "string" ? (STATUS_WORD[v] ?? v) : "");
const num = (d: Detail, k: string) => (typeof d[k] === "number" ? (d[k] as number) : null);
const str = (d: Detail, k: string) => (typeof d[k] === "string" ? (d[k] as string) : null);
const order = (d: Detail) => (num(d, "orderNumber") !== null ? `Order #${num(d, "orderNumber")}` : "An order");
const money = (d: Detail, k: string) => {
  const m = num(d, k);
  const c = str(d, "currency");
  return m !== null && c && /^[A-Z]{3}$/.test(c) ? formatMinor(m, c) : null;
};
const LIMIT_LABEL: Record<string, string> = { products: "products", staff_accounts: "staff accounts", stores: "stores", events_monthly: "events per month", orders_monthly: "orders per month" };

type Describe = (d: Detail) => string;
const KNOWN: Record<string, Describe> = {
  "counter.sale_created": (d) => `A bill was created at the counter${money(d, "totalMinor") ? ` for ${money(d, "totalMinor")}` : ""}.`,
  "counter.sale_voided": () => "A counter bill was voided and the items went back to stock.",
  "day.closed": () => "A business day was closed.",
  "day.reopened": () => "A closed business day was reopened by the owner.",
  "blog.post.created": () => "A blog post draft was created.",
  "blog.post.updated": () => "A blog post was edited.",
  "blog.post.published": () => "A blog post was published.",
  "blog.post.unpublished": () => "A blog post was taken off the storefront.",
  "blog.post.archived": () => "A blog post was archived.",
  "order.placed": (d) => `${order(d)} was placed${money(d, "totalMinor") ? ` for ${money(d, "totalMinor")}` : ""}.`,
  "order.created_manually": (d) => `${order(d)} was entered by a team member${money(d, "totalMinor") ? ` for ${money(d, "totalMinor")}` : ""}.`,
  "order.status_changed": (d) => `${order(d)} moved from ${word(d.from) || "its earlier status"} to ${word(d.to) || "a new status"}.`,
  "order.cancelled": (d) => `${order(d)} was cancelled.`,
  "order.cash_collected": (d) => `Cash was recorded as collected for ${order(d).toLowerCase()}.`,
  "order.refund_recorded": (d) => `A refund${money(d, "amountMinor") ? ` of ${money(d, "amountMinor")}` : ""} was recorded for ${order(d).toLowerCase()}.`,
  "order.invoice_issued": (d) => `Invoice ${num(d, "invoiceNumber") ?? ""} was issued for ${order(d).toLowerCase()}.`.replace("Invoice  was", "An invoice was"),
  "order.tracking_updated": (d) => `Tracking details were updated for ${order(d).toLowerCase()}.`,
  "order.note_added": (d) => `A note was added to ${order(d).toLowerCase()}.`,
  "order.tags_changed": (d) => `Tags were changed on ${order(d).toLowerCase()}.`,
  "order.cancel_requested_by_buyer": (d) => `A buyer asked to cancel ${order(d).toLowerCase()}.`,
  "product.created": (d) => `A product was added${str(d, "slug") ? ` (${str(d, "slug")})` : ""}.`,
  "product.updated": () => "A product was changed.",
  "product.archived": () => "A product was archived.",
  "product.images_attached": (d) => `${num(d, "count") ?? "Some"} photo(s) were attached to a product.`,
  "product.image_removed": () => "A product photo was removed.",
  "variant.created": (d) => `A product variant was added${str(d, "sku") ? ` (SKU ${str(d, "sku")})` : ""}.`,
  "variant.updated": () => "A product variant was changed.",
  "variant.archived": (d) => `A product variant was archived${str(d, "sku") ? ` (SKU ${str(d, "sku")})` : ""}.`,
  "inventory.adjusted": (d) => `Stock was adjusted${str(d, "sku") ? ` for SKU ${str(d, "sku")}` : ""}${num(d, "delta") !== null ? ` by ${num(d, "delta")}` : ""}.`,
  "category.created": () => "A category was added.",
  "category.updated": () => "A category was changed.",
  "category.archived": () => "A category was archived.",
  "media.uploaded": () => "A photo was uploaded.",
  "media.deleted": () => "A photo was deleted.",
  "discount.created": (d) => `A coupon was created${str(d, "code") ? ` (${str(d, "code")})` : ""}.`,
  "discount.updated": () => "A coupon was changed.",
  "discount.enabled": (d) => `Coupon ${str(d, "code") ?? ""} was switched on.`.replace("Coupon  was", "A coupon was"),
  "discount.disabled": (d) => `Coupon ${str(d, "code") ?? ""} was switched off.`.replace("Coupon  was", "A coupon was"),
  "tax_rate.saved": () => "A tax rate was saved.",
  "tax_rate.deleted": () => "A tax rate was removed.",
  "commerce_settings.updated": () => "Checkout settings were changed.",
  "commerce_settings.shipping_tax_reviewed": () => "Shipping and tax were confirmed as reviewed.",
  "store.created": () => "A store was created.",
  "store.published": () => "The store was published.",
  "store.unpublished": () => "The store was taken offline.",
  "storefront.theme_updated": () => "The storefront theme was changed.",
  "storefront.page_updated": (d) => `A store page was ${d.published === true ? "published" : "saved"}${str(d, "slug") ? ` (${str(d, "slug")})` : ""}.`,
  "storefront.home_draft_saved": () => "A homepage draft was saved.",
  "storefront.home_draft_composed": () => "A homepage draft was generated.",
  "storefront.home_published": () => "The homepage was published.",
  "storefront.home_rolled_back": () => "The homepage was rolled back to an earlier version.",
  "storefront.defaults_reapplied": () => "Storefront defaults were applied again.",
  "template.applied": () => "A store template was applied.",
  "template.rolled_back": () => "A store template change was rolled back.",
  "brand.profile_saved": (d) => `The brand profile was saved${num(d, "version") !== null ? ` (version ${num(d, "version")})` : ""}.`,
  "brand.profile_reverted": () => "The brand profile was restored to an earlier version.",
  "seo.updated": () => "Search settings were changed.",
  "seo.redirect_created": () => "A redirect was added.",
  "seo.redirect_deleted": () => "A redirect was removed.",
  "domain.added": (d) => `Domain ${str(d, "hostname") ?? ""} was added.`.replace("Domain  was", "A domain was"),
  "domain.re_added": (d) => `Domain ${str(d, "hostname") ?? ""} was added again.`.replace("Domain  was", "A domain was"),
  "domain.removed": (d) => `Domain ${str(d, "hostname") ?? ""} was removed.`.replace("Domain  was", "A domain was"),
  "domain.checked": (d) => `Domain ${str(d, "hostname") ?? ""} was checked.`.replace("Domain  was", "A domain was"),
  "domain.primary_set": (d) => `Domain ${str(d, "hostname") ?? ""} was made the main address.`.replace("Domain  was", "A domain was"),
  "domain.verification_lost": (d) => `Ownership of ${str(d, "hostname") ?? "a domain"} could no longer be confirmed.`,
  "team.invited": (d) => `A team member was invited as ${str(d, "role") ?? "a new role"}.`,
  "team.invite_resent": () => "An invitation was sent again.",
  "team.invite_revoked": () => "An invitation was cancelled.",
  "team.invite_accepted": (d) => `An invitation was accepted${str(d, "role") ? ` (${str(d, "role")})` : ""}.`,
  "team.role_changed": (d) => `A team member's role changed${str(d, "from") && str(d, "to") ? ` from ${str(d, "from")} to ${str(d, "to")}` : ""}.`,
  "team.member_removed": () => "A team member was removed.",
  "integration.created": () => "A website connection was created.",
  "integration.connected": () => "A website connection was marked connected.",
  "integration.disconnected": () => "A connection was disconnected.",
  "integration.reconnect_started": () => "A connection was set up again.",
  "integration.credentials_saved": () => "Connection credentials were saved.",
  "integration.credentials_deleted": () => "Connection credentials were deleted.",
  "integration.webhook_secret_rotated": () => "A connection secret was replaced.",
  "integration.test_succeeded": () => "A connection test passed.",
  "integration.test_failed": () => "A connection test failed.",
  "connector.import_started": () => "An import from a connected store was started.",
  "api_key.rotated": () => "A website API key was replaced.",
  "ai.limits_changed": () => "AI limits were changed.",
  "ai.provider_saved": () => "An AI provider was connected.",
  "ai.provider_updated": () => "The AI provider settings were changed.",
  "ai.provider_key_rotated": () => "The AI provider key was replaced.",
  "ai.provider_deleted": () => "The AI provider was removed.",
  "ai_feature.enabled": () => "An AI feature was switched on.",
  "ai_feature.disabled": () => "An AI feature was switched off.",
  "studio.job_started": () => "A Product Studio run was started.",
  "assistant.action": () => "The assistant made a change on your behalf.",
  "automation.created": () => "An automation was created.",
  "automation.updated": () => "An automation was changed.",
  "automation.activated": () => "An automation was switched on.",
  "automation.paused": () => "An automation was paused.",
  "automation.reset_to_draft": () => "An automation was set back to draft.",
  "automation.run_cancelled": () => "An automation run was cancelled.",
  "automation.run_retried": () => "An automation run was retried.",
  "review.approved": () => "A review was approved.",
  "review.rejected": () => "A review was rejected.",
  "review.hidden": () => "A review was hidden.",
  "tenant.created": () => "The workspace was created.",
  "account.email_verified": () => "An email address was confirmed.",
  "account.password_reset_requested": () => "A password reset was requested.",
  "account.password_reset_completed": () => "A password was reset.",
  "report.exported": (d) => `A report was downloaded as CSV${str(d, "report") ? ` (${str(d, "report")})` : ""}.`,
  "limits.changed_by_platform": (d) => `The platform changed your limit for ${LIMIT_LABEL[str(d, "limitKey") ?? ""] ?? "a usage item"}${num(d, "to") !== null ? ` to ${num(d, "to")?.toLocaleString("en-US")}` : str(d, "to") ? ` to ${str(d, "to")}` : ""}.`,
};

export interface AuditLine {
  /** One plain sentence, or the raw action name for an action this file does not know. */
  text: string;
  known: boolean;
}

export function describeAudit(action: string, summary: unknown, opts: { isSensitive?: boolean } = {}): AuditLine {
  const fn = KNOWN[action];
  if (!fn) {
    const m = /^consent\.(\w+)$/.exec(action);
    if (m) return { text: `Messaging consent was recorded as ${m[1]!.replace(/_/g, " ")}.`, known: true };
    return { text: action.slice(0, 120), known: false };
  }
  // Sensitive rows never use stored details (they are fixed sentences).
  const detail = opts.isSensitive ? {} : safeDetail(summary);
  return { text: fn(detail), known: true };
}

export const KNOWN_ACTION_COUNT = Object.keys(KNOWN).length;
