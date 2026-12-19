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
  "connector.sync",
  "connector.data.read",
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

/* Store connectors (WooCommerce). Credentials stay under integration.manage (owner, admin). Starting or resuming an
 * import only reads from the merchant's own store, so managers may do it; every role that can see the store may read
 * the imported (read-only) mirror. */
for (const r of ["admin", "manager"] as const) (matrix[r] as Set<Action>).add("connector.sync");
for (const r of ["admin", "manager", "staff", "analyst"] as const) (matrix[r] as Set<Action>).add("connector.data.read");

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
