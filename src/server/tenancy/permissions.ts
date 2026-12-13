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
  ]),
  staff: new Set<Action>(["store.read", "integration.read", "catalogue.read"]),
  analyst: new Set<Action>(["store.read", "integration.read", "events.read", "ai.read", "automation.read", "catalogue.read"]),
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
<<<<<<< HEAD
    "automation.read",
    "automation.manage",
  ]),
  manager: new Set<Action>([
    "store.read",
    "store.update",
    "integration.read",
    "events.read",
    "ai.use",
    "ai.read",
    "automation.read",
  ]),
  staff: new Set<Action>(["store.read", "integration.read"]),
  analyst: new Set<Action>(["store.read", "integration.read", "events.read", "ai.read", "automation.read"]),
=======
    "catalogue.read",
    "catalogue.write",
  ]),
  manager: new Set<Action>([
    "store.read",
    "store.update",
    "integration.read",
    "events.read",
    "ai.use",
    "ai.read",
    "catalogue.read",
    "catalogue.write",
  ]),
  staff: new Set<Action>(["store.read", "integration.read", "catalogue.read"]),
  analyst: new Set<Action>(["store.read", "integration.read", "events.read", "ai.read", "catalogue.read"]),
>>>>>>> worktree-agent-ae7ac359e7b43e6ff
};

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
