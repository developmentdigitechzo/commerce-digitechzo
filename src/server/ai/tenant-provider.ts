/**
 * Which AI provider may a tenant use for a capability?
 *
 * INTEGRATION SEAM. The per-organization "bring your own AI key" settings (encrypted with the secret box)
 * are built separately. Until they are wired in here, this returns "not configured" for every tenant, so
 * every AI feature shows "Needs AI key" and no request can leave the server. A platform-paid provider is
 * also NOT configured: it needs founder approval first (CLAUDE.md rule 5).
 *
 * To wire it: call `setTenantAiProviderResolver` once at start-up (or replace the default below) with a
 * function that reads the tenant's saved provider and decrypts the key with `src/server/security/secret-box.ts` (AAD bound to the tenant). Keys must never be logged or returned
 * to the browser; the resolution object stays on the server.
 */
import type { Db } from "@/server/db/factory";

export type TenantAiCapability = "text" | "image";
export type TenantAiProviderKind = "gemini" | "openai-compatible";

export type TenantAiResolution =
  | { configured: false; reason: "not_configured" | "capability_not_supported" }
  | {
      configured: true;
      /** Whose key pays for the call. */
      source: "tenant" | "platform";
      kind: TenantAiProviderKind;
      apiKey: string;
      /** Required for openai-compatible; optional override for gemini (tests). https only outside tests. */
      baseUrl?: string;
      model: string;
    };

export type TenantAiResolver = (db: Db, tenantId: string, capability: TenantAiCapability) => Promise<TenantAiResolution>;

const notConfigured: TenantAiResolver = async () => ({ configured: false, reason: "not_configured" });
let resolver: TenantAiResolver = notConfigured;

export function setTenantAiProviderResolver(fn: TenantAiResolver | null): void {
  resolver = fn ?? notConfigured;
}

/** Takes a tenant id (not a browser value): callers pass `ctx.tenantId` or the tenant of a server-resolved store. */
export async function resolveTenantAiProvider(db: Db, ctx: { tenantId: string }, capability: TenantAiCapability): Promise<TenantAiResolution> {
  try {
    return await resolver(db, ctx.tenantId, capability);
  } catch {
    // A broken settings read must never turn into "use some other key".
    return { configured: false, reason: "not_configured" };
  }
}
