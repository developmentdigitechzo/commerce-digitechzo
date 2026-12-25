/**
 * Platform staff permission matrix. Separate from the merchant matrix (`tenancy/permissions.ts`): platform roles
 * and tenant roles never mix. v1 is READ-ONLY, so every action is a read or a list; suspend/delete/impersonate
 * do not exist (BL-PLT-22). Hiding a button is not authorization: every platform service calls `platformAuthorize`.
 */
import { DomainError } from "@/server/modules/errors";

export const platformRoles = ["platform_owner", "platform_support_readonly"] as const;
export type PlatformRole = (typeof platformRoles)[number];

export const platformActions = ["platform.overview.read", "platform.tenants.list", "platform.tenant.read", "platform.audit.read", "platform.limits.read", "platform.limits.manage"] as const;
export type PlatformAction = (typeof platformActions)[number];

const matrix: Record<PlatformRole, ReadonlySet<PlatformAction>> = {
  platform_owner: new Set(platformActions),
  platform_support_readonly: new Set<PlatformAction>(["platform.overview.read", "platform.tenants.list", "platform.tenant.read", "platform.limits.read"]),
};

export interface PlatformContext {
  adminId: string;
  email: string;
  role: PlatformRole;
}

export function platformCan(role: PlatformRole, action: PlatformAction): boolean {
  return matrix[role]?.has(action) ?? false;
}

export function platformAuthorize(ctx: PlatformContext, action: PlatformAction): void {
  if (!platformCan(ctx.role, action)) {
    throw new DomainError("forbidden", "You do not have permission to view this.");
  }
}
