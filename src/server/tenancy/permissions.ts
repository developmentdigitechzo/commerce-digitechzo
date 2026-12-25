/**
 * Server-side permission matrix (PRD §13). UI visibility is never authorization;
 * every protected service function calls `authorize(ctx, action)`.
 */
import type { Role } from "@/server/db/schema";
import { DomainError } from "@/server/modules/errors";

export const actions = [
  "store.read",
  "store.create",
  "store.update",
  "store.publish",
  "integration.read",
  "integration.manage",
  "events.read",
  "audit.read",
  "team.read",
  "team.manage",
  "billing.manage",
  "ai.use",
  "ai.read",
  "ai.manage",
  "automation.read",
  "automation.manage",
  "catalogue.read",
  "catalogue.write",
  "usage.read",
  "usage.manage",
  "orders.read",
  "orders.write",
  "orders.refund",
  "storefront.manage",
  "template.manage",
  "brand.read",
  "brand.manage",
  "domain.manage",
  "seo.manage",
  "analytics.read",
  "analytics.operational",
  "discounts.read",
  "discounts.manage",
  "commerce.manage",
  "orders.create",
  "returns.manage",
  "media.manage",
  "creative.use",
  "storefront.design",
  "storefront.publish",
  "connector.sync",
  "connector.data.read",
  "assistant.use",
  "ai.settings.manage",
  "customers.read",
  "reviews.moderate",
  "blog.write",
  "blog.publish",
  "counter.bill",
  "stock.audit",
  "day.close",
  "reports.read",
] as const;
export type Action = (typeof actions)[number];

const matrix: Record<Role, ReadonlySet<Action>> = {
  owner: new Set(actions),
  admin: new Set<Action>([
    "store.read",
    "store.create",
    "store.update",
    "store.publish",
    "integration.read",
    "integration.manage",
    "events.read",
    "audit.read",
    "team.read",
    "team.manage",
    "ai.use",
    "ai.read",
    "ai.manage",
    "automation.read",
    "automation.manage",
    "catalogue.read",
    "catalogue.write",
    "usage.read",
    "usage.manage",
    "orders.read",
    "orders.write",
    "orders.refund",
    "storefront.manage",
    "template.manage",
    "domain.manage",
    "seo.manage",
  ]),
  manager: new Set<Action>([
    "store.read",
    "store.update",
    "integration.read",
    "events.read",
    "ai.use",
    "ai.read",
    "automation.read",
    "catalogue.read",
    "catalogue.write",
    "usage.read",
    "orders.read",
    "orders.write",
    "orders.refund",
    "storefront.manage",
    "template.manage",
    "seo.manage",
  ]),
  staff: new Set<Action>(["store.read", "integration.read", "catalogue.read", "orders.read", "orders.write"]),
  analyst: new Set<Action>(["store.read", "integration.read", "events.read", "ai.read", "automation.read", "catalogue.read", "usage.read", "orders.read"]),
};

/* Phase G (brand profile). Added as separate statements so parallel matrix edits merge cleanly. */
for (const r of ["admin", "manager"] as const) {
  (matrix[r] as Set<Action>).add("brand.read");
  (matrix[r] as Set<Action>).add("brand.manage");
}
for (const r of ["staff", "analyst"] as const) (matrix[r] as Set<Action>).add("brand.read");

/* Dashboard: full numbers (revenue, order value, top products) vs operational numbers (counts, stock, setup). */
for (const r of ["admin", "manager", "analyst"] as const) (matrix[r] as Set<Action>).add("analytics.read");
for (const r of ["admin", "manager", "analyst", "staff"] as const) (matrix[r] as Set<Action>).add("analytics.operational");
/* Growth Studio phases B+C (homepage design). Editing a draft: owner, admin, manager. Publishing or rolling back
   what shoppers see: owner and admin only. Staff and analysts cannot change the storefront design. */
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("storefront.design");
(matrix.admin as Set<Action>).add("storefront.publish");
/* Store connectors (WooCommerce). Credentials stay under integration.manage (owner, admin). Starting or resuming an
 * import only reads from the merchant's own store, so managers may do it; every role that can see the store may read
 * the imported (read-only) mirror. */
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("connector.sync");
for (const r of ["admin", "manager", "staff", "analyst"] as const) (matrix[r] as Set<Action>).add("connector.data.read");
/* Chat Everything assistant: every role may talk to it; each tool still enforces its own permission. */
for (const r of ["admin", "manager", "staff", "analyst"] as const) (matrix[r] as Set<Action>).add("assistant.use");
/* Merchant-owned AI provider key ("bring your own key"): owner and admin only. */
(matrix.admin as Set<Action>).add("ai.settings.manage");

/* Media library and Product Studio. Uploading, attaching and removing photos, and running the studio or copy
   drafts: owner, admin, manager. Staff and analysts can see product photos (catalogue.read) but not change them.
   Switching a shopper-facing AI feature on or off uses the existing ai.manage (owner, admin). */
for (const r of ["admin", "manager"] as const) {
  (matrix[r] as Set<Action>).add("media.manage");
  (matrix[r] as Set<Action>).add("creative.use");
}

/* Buyer accounts: the customer list holds personal data, so analysts (numbers only) are left out. Moderation is a publishing decision. */
for (const r of ["admin", "manager", "staff"] as const) (matrix[r] as Set<Action>).add("customers.read");
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("reviews.moderate");
/* Blog. Writing and editing drafts: owner, admin, manager. Publishing, unpublishing and archiving what shoppers read: owner and admin. */
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("blog.write");
(matrix.admin as Set<Action>).add("blog.publish");
/* Commerce essentials. Coupons, delivery zones and tax change what every buyer pays: owner, admin, manager only. */
for (const r of ["admin", "manager"] as const) {
  (matrix[r] as Set<Action>).add("discounts.manage");
  (matrix[r] as Set<Action>).add("commerce.manage");
}
for (const r of ["admin", "manager", "staff", "analyst"] as const) (matrix[r] as Set<Action>).add("discounts.read");
/* Staff take phone orders and handle returned parcels; recording a refund still needs orders.refund. */
for (const r of ["admin", "manager", "staff"] as const) {
  (matrix[r] as Set<Action>).add("orders.create");
  (matrix[r] as Set<Action>).add("returns.manage");
}

/* Unified operations (counter billing, stock audit, day closing). Staff work the counter and count stock; closing
   the day and voiding a bill (orders.refund) stay with owner, admin, manager. Reopening a closed day is owner-only
   (checked in the service). The analyst role can read reports only. */
for (const r of ["admin", "manager", "staff"] as const) {
  (matrix[r] as Set<Action>).add("counter.bill");
  (matrix[r] as Set<Action>).add("stock.audit");
}
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("day.close");
/* Store reports and CSV exports show money and per-product sales: same audience as the full dashboard numbers. */
for (const r of ["admin", "manager", "analyst"] as const) (matrix[r] as Set<Action>).add("reports.read");

export interface TenantContext {
  userId: string;
  tenantId: string;
  role: Role;
}

export function can(role: Role, action: Action): boolean {
  return matrix[role].has(action);
}

export function authorize(ctx: TenantContext, action: Action): void {
  if (!can(ctx.role, action)) {
    throw new DomainError("forbidden", "You do not have permission to perform this action. Ask your workspace owner.");
  }
}
