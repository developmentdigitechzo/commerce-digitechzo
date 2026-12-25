/**
 * Per-tenant AI provider ("bring your own key"). Owner/admin only (`ai.settings.manage`).
 *
 * The API key is write-only: it is encrypted with AES-256-GCM (secret-box, AAD = tenant id) before it
 * touches the database, and no function here ever returns it to a caller outside the server's own
 * assistant code path (`loadTenantProvider`). It is never logged and never written to audit rows.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AI_PROVIDER_TYPES, type AiProviderType, type AiSettingsView, type AiTestResult } from "@/lib/ai-provider-options";
import type { Db } from "@/server/db/factory";
import { assistantAiSettings } from "@/server/db/schema";
import { decryptSecret, encryptSecret, parseCredentialsKey, SecretBoxError } from "@/server/security/secret-box";

const SECRET_KEY_ENV = "INTEGRATION_CREDENTIALS_KEY";
/** AAD purpose tag: an AI key ciphertext can never be decrypted as another credential kind, or for another tenant. */
const aad = (tenantId: string) => `${tenantId}:ai-provider-key`;
import { parseSafeUrl, SafeHttpError } from "@/server/security/safe-http";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { zodFieldErrors } from "./validation";

const saveSchema = z.object({
  providerType: z.enum(AI_PROVIDER_TYPES),
  model: z
    .string()
    .trim()
    .min(1, "Enter the model id exactly as your provider names it.")
    .max(120)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, "Use the model id exactly as your provider names it (letters, numbers and . _ : / @ -)."),
  baseUrl: z.string().trim().max(300).optional(),
  /** Empty = keep the saved key (only allowed when one exists for the same provider type). */
  apiKey: z.string().trim().max(400).optional(),
});
export type SaveAiSettingsInput = z.input<typeof saveSchema>;

export interface AiSettingsDeps {
  keys?: { current: Buffer };
  env?: Record<string, string | undefined>;
}

/**
 * Merchant AI keys are only ever sealed with the REAL server key. Unlike store connectors in development,
 * there is no fallback to the public development key: without INTEGRATION_CREDENTIALS_KEY nothing is saved.
 */
const keyOf = (deps: AiSettingsDeps): Buffer | null => deps.keys?.current ?? parseCredentialsKey((deps.env ?? process.env)[SECRET_KEY_ENV]);
const ready = (deps: AiSettingsDeps) => keyOf(deps) !== null;

function normaliseBaseUrl(type: AiProviderType, raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  if (type !== "openai_compatible") throw new DomainError("validation", "Please correct the highlighted fields.", { baseUrl: "A custom address is only used for OpenAI-compatible providers. Leave it empty." });
  try {
    const u = parseSafeUrl(v);
    if (u.search) throw new SafeHttpError("invalid_url", "The address must not contain a query string.");
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch (e) {
    const why = e instanceof SafeHttpError ? e.message : "The address is not valid.";
    throw new DomainError("validation", "Please correct the highlighted fields.", { baseUrl: `${why} Use a public https address such as https://api.example.com/v1.` });
  }
}

export async function getAiSettingsRow(db: Db, tenantId: string) {
  const [row] = await db.select().from(assistantAiSettings).where(eq(assistantAiSettings.tenantId, tenantId)).limit(1);
  return row ?? null;
}

/** What the settings screen may show. NEVER contains the key or its ciphertext. */
export async function getAiSettings(db: Db, ctx: TenantContext, deps: AiSettingsDeps = {}): Promise<Omit<AiSettingsView, "engine">> {
  authorize(ctx, "ai.settings.manage");
  const row = await getAiSettingsRow(db, ctx.tenantId);
  return {
    configured: Boolean(row),
    providerType: (row?.providerType as AiProviderType | undefined) ?? null,
    model: row?.model ?? null,
    baseUrl: row?.baseUrl ?? null,
    keyLast4: row?.keyLast4 ?? null,
    lastTestResult: (row?.lastTestResult as AiTestResult | null | undefined) ?? null,
    lastTestedAt: row?.lastTestedAt?.toISOString() ?? null,
    storageReady: ready(deps),
  };
}

/** Saves provider + model, and the key when one is given (first save or rotation). */
export async function saveAiSettings(db: Db, ctx: TenantContext, input: SaveAiSettingsInput, deps: AiSettingsDeps = {}): Promise<void> {
  authorize(ctx, "ai.settings.manage");
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(parsed.error));
  const { providerType, model } = parsed.data;
  const baseUrl = normaliseBaseUrl(providerType, parsed.data.baseUrl);
  const apiKey = parsed.data.apiKey ?? "";
  const existing = await getAiSettingsRow(db, ctx.tenantId);

  if (!apiKey && (!existing || existing.providerType !== providerType || (existing.baseUrl ?? null) !== baseUrl)) {
    // A saved key is only ever reused for the same provider AND address, so it can never be sent somewhere new.
    throw new DomainError("validation", "Please correct the highlighted fields.", {
      apiKey: existing ? "Enter the API key again when you change the provider or its address." : "Enter the API key from your AI provider.",
    });
  }
  if (apiKey && (apiKey.length < 8 || /\s/.test(apiKey))) {
    throw new DomainError("validation", "Please correct the highlighted fields.", { apiKey: "That does not look like an API key. Paste it exactly as your provider shows it." });
  }
  let sealed: { keyCiphertext: string; keyLast4: string } | null = null;
  if (apiKey) {
    if (!ready(deps)) {
      throw new DomainError("unavailable", `Keys cannot be saved yet because the server's encryption key (${SECRET_KEY_ENV}) is not set. Nothing was saved. Ask whoever runs this installation to set it.`);
    }
    try {
      sealed = { keyCiphertext: encryptSecret(apiKey, aad(ctx.tenantId), keyOf(deps)!), keyLast4: apiKey.slice(-4) };
    } catch (e) {
      if (e instanceof SecretBoxError) throw new DomainError("unavailable", "The key could not be encrypted, so nothing was saved. The server's encryption key is not usable.");
      throw e;
    }
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    if (existing) {
      await tx
        .update(assistantAiSettings)
        .set({ providerType, model, baseUrl, ...(sealed ?? {}), lastTestResult: null, lastTestedAt: null, updatedBy: ctx.userId, updatedAt: now })
        .where(eq(assistantAiSettings.tenantId, ctx.tenantId));
    } else {
      await tx.insert(assistantAiSettings).values({ tenantId: ctx.tenantId, providerType, model, baseUrl, ...sealed!, updatedBy: ctx.userId });
    }
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      actorType: "user",
      actorId: ctx.userId,
      action: existing ? (sealed ? "ai.provider_key_rotated" : "ai.provider_updated") : "ai.provider_saved",
      targetType: "tenant",
      targetId: ctx.tenantId,
      summary: { providerType, model, customAddress: Boolean(baseUrl), keyChanged: Boolean(sealed) },
      isSensitive: true,
    });
  });
}

export async function deleteAiSettings(db: Db, ctx: TenantContext): Promise<boolean> {
  authorize(ctx, "ai.settings.manage");
  return db.transaction(async (tx) => {
    const gone = await tx.delete(assistantAiSettings).where(eq(assistantAiSettings.tenantId, ctx.tenantId)).returning({ id: assistantAiSettings.id });
    if (gone.length === 0) return false;
    await recordAudit(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      actorType: "user",
      actorId: ctx.userId,
      action: "ai.provider_deleted",
      targetType: "tenant",
      targetId: ctx.tenantId,
      summary: { keyDeleted: true },
      isSensitive: true,
    });
    return true;
  });
}

export async function recordAiTestResult(db: Db, ctx: TenantContext, result: AiTestResult): Promise<void> {
  authorize(ctx, "ai.settings.manage");
  await db.update(assistantAiSettings).set({ lastTestResult: result, lastTestedAt: new Date() }).where(eq(assistantAiSettings.tenantId, ctx.tenantId));
}

export interface TenantProvider {
  providerType: AiProviderType;
  model: string;
  baseUrl: string | null;
  apiKey: string;
}

/**
 * SERVER-INTERNAL: the decrypted provider of ONE tenant, for building that tenant's own outbound AI call.
 * Always keyed by the caller's server-resolved tenant id; the ciphertext is bound to that tenant (AAD), so
 * a row copied to another tenant cannot be decrypted. Returns "unreadable" instead of throwing.
 */
export async function loadTenantProvider(db: Db, tenantId: string, deps: AiSettingsDeps = {}): Promise<TenantProvider | "unreadable" | null> {
  const row = await getAiSettingsRow(db, tenantId);
  if (!row) return null;
  const key = keyOf(deps);
  if (!key) return "unreadable";
  try {
    return { providerType: row.providerType as AiProviderType, model: row.model, baseUrl: row.baseUrl, apiKey: decryptSecret(row.keyCiphertext, aad(tenantId), key) };
  } catch {
    return "unreadable";
  }
}
