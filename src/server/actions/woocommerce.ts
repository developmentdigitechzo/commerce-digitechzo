"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { setActiveStore } from "@/server/modules/accounts";
import {
  connectWooStore,
  continueWooImport,
  deleteWooCredentials,
  disconnectWooStore,
  rotateWooWebhookSecret,
  saveWooCredentials,
  startWooImport,
  testWooConnection,
} from "@/server/modules/woocommerce";
import { logger } from "@/server/logging";
import { DomainError } from "@/server/modules/errors";
import { accountLimiters } from "@/server/security/account-limiters";
import { formValues, toFormState, type FormState } from "./result";

/** Inline work done by a button click: small, so the page answers quickly; the worker continues the rest. */
const INLINE_STEP = { maxRequests: 4 } as const;

export interface WooConnectState extends FormState {
  storeId?: string;
  /** Public webhook address token (not secret). */
  siteId?: string;
  /** One-time display: never stored in clear, never shown again. */
  webhookSecret?: string;
  testOk?: boolean;
  testMessage?: string;
}

export interface WooSecretState extends FormState {
  webhookSecret?: string;
}

const integrationPath = (storeId: string) => `/app/stores/${storeId}/integration`;

export async function connectWooStoreAction(_prev: WooConnectState, fd: FormData): Promise<WooConnectState> {
  // Keys are never echoed back into the form (only the name and address are kept after an error).
  const values = formValues(fd, ["name", "siteUrl"]);
  const keys = formValues(fd, ["consumerKey", "consumerSecret"]);
  try {
    const { session, ctx } = await requireContext();
    const db = await getDb();
    const res = await connectWooStore(db, ctx, {
      name: values.name!,
      siteUrl: values.siteUrl!,
      consumerKey: keys.consumerKey!,
      consumerSecret: keys.consumerSecret!,
    });
    // Committed. Follow-ups are best effort and must never hide the one-time webhook secret.
    let testOk: boolean | undefined;
    let testMessage: string | undefined;
    try {
      await setActiveStore(db, session.sessionId, res.store.id);
      const test = await testWooConnection(db, ctx, res.store.id);
      testOk = test.ok;
      testMessage = test.ok ? undefined : test.message;
      revalidatePath("/app", "layout");
    } catch (followUp) {
      logger.error("woocommerce connect follow-up failed", { storeId: res.store.id, error: followUp });
      testOk = false;
      testMessage = "The connection test could not run. Open the connection page and press Test connection.";
    }
    return { ok: true, storeId: res.store.id, siteId: res.integration.publicSiteId, webhookSecret: res.webhookSecret, testOk, testMessage };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function testWooConnectionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    if (!(await accountLimiters.connectionTest.takeAsync(`woo:${ctx.tenantId}`))) throw new DomainError("rate_limited", "You have tested the connection several times. Wait a minute, then try again.");
    const result = await testWooConnection(await getDb(), ctx, storeId);
    revalidatePath(integrationPath(storeId));
    revalidatePath(`/app/stores/${storeId}`);
    return result.ok
      ? { ok: true, message: "Connection test passed. Your WooCommerce store is connected." }
      : { ok: false, message: `Connection test failed: ${result.message}` };
  } catch (e) {
    return toFormState(e);
  }
}

export async function saveWooCredentialsAction(_prev: WooSecretState, fd: FormData): Promise<WooSecretState> {
  const storeId = String(fd.get("storeId") ?? "");
  const keys = formValues(fd, ["consumerKey", "consumerSecret"]);
  const siteUrl = String(fd.get("siteUrl") ?? "").trim();
  try {
    const { ctx } = await requireContext();
    const res = await saveWooCredentials(await getDb(), ctx, storeId, {
      consumerKey: keys.consumerKey!,
      consumerSecret: keys.consumerSecret!,
      ...(siteUrl ? { siteUrl } : {}),
    });
    revalidatePath(integrationPath(storeId));
    return {
      ok: true,
      message: "Keys saved. Run Test connection to confirm they work.",
      ...(res.webhookSecret ? { webhookSecret: res.webhookSecret } : {}),
    };
  } catch (e) {
    return toFormState(e, siteUrl ? { siteUrl } : undefined);
  }
}

export async function rotateWebhookSecretAction(_prev: WooSecretState, fd: FormData): Promise<WooSecretState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    const { webhookSecret } = await rotateWooWebhookSecret(await getDb(), ctx, storeId);
    revalidatePath(integrationPath(storeId));
    return { ok: true, webhookSecret, message: "New webhook secret issued. Update it in every WooCommerce webhook now; the old one no longer works." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function deleteWooCredentialsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    if (fd.get("confirm") !== "yes") return { ok: false, message: "Confirm that you want to remove the saved keys." };
    await deleteWooCredentials(await getDb(), ctx, storeId);
    revalidatePath(integrationPath(storeId));
    return { ok: true, message: "Saved keys removed. Imports are stopped until you add new keys." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function startWooImportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    await startWooImport(db, ctx, storeId);
    const outcome = await continueWooImport(db, ctx, storeId, undefined, INLINE_STEP);
    revalidatePath(integrationPath(storeId));
    return { ok: true, message: outcomeMessage(outcome) };
  } catch (e) {
    return toFormState(e);
  }
}

export async function continueWooImportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    const outcome = await continueWooImport(await getDb(), ctx, storeId, undefined, INLINE_STEP);
    revalidatePath(integrationPath(storeId));
    return { ok: true, message: outcomeMessage(outcome) };
  } catch (e) {
    return toFormState(e);
  }
}

function outcomeMessage(outcome: Awaited<ReturnType<typeof continueWooImport>>): string {
  switch (outcome) {
    case null:
      return "Nothing to run right now: the import is waiting for its next retry or is being run by the background worker.";
    case "completed":
      return "Import finished.";
    case "partially_completed":
      return "Import finished with some problems. See the details below.";
    case "queued":
      return "Part of the import ran. Press Continue import to fetch more (the background worker also continues it when it is running).";
    case "needs_attention":
      return "The import needs your attention. See the reason below.";
    case "failed":
      return "The import failed. See the reason below.";
    case "cancelled":
      return "The import was stopped.";
    default:
      return "The import is in progress.";
  }
}

export async function disconnectWooAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  try {
    const { ctx } = await requireContext();
    if (fd.get("confirm") !== "DISCONNECT") {
      return { ok: false, message: "Type DISCONNECT to confirm.", fieldErrors: { confirm: "Type DISCONNECT to confirm." } };
    }
    await disconnectWooStore(await getDb(), ctx, storeId);
    revalidatePath(integrationPath(storeId));
    revalidatePath(`/app/stores/${storeId}`);
    return { ok: true, message: "Disconnected. Saved keys were deleted, imports stopped and webhooks are refused. Imported data is kept read-only." };
  } catch (e) {
    return toFormState(e);
  }
}
