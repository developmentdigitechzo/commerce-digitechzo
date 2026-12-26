"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { setActiveStore } from "@/server/modules/accounts";
import { createNativeStore, getStore, publishStore } from "@/server/modules/stores";
import {
  connectCustomStore,
  disconnectIntegration,
  reconnectIntegration,
  rotateServerKey,
} from "@/server/modules/integrations";
import { isDomainError } from "@/server/modules/errors";
import { formValues, toFormState, type FormState } from "./result";

export async function createNativeStoreAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name", "country", "currency", "timezone"]);
  let storeId: string;
  try {
    const { session, ctx } = await requireContext();
    const db = await getDb();
    const store = await createNativeStore(db, ctx, {
      name: values.name!,
      country: values.country!,
      currency: values.currency!,
      timezone: values.timezone!,
    });
    await setActiveStore(db, session.sessionId, store.id);
    storeId = store.id;
  } catch (e) {
    return toFormState(e, values);
  }
  revalidatePath("/app", "layout");
  redirect(`/app/stores/${storeId}`);
}

export interface CredentialsState extends FormState {
  storeId?: string;
  secret?: string;
  siteId?: string;
}

export async function connectCustomStoreAction(_prev: CredentialsState, fd: FormData): Promise<CredentialsState> {
  const values = formValues(fd, ["name", "websiteUrl"]);
  try {
    const { session, ctx } = await requireContext();
    const db = await getDb();
    const res = await connectCustomStore(db, ctx, { name: values.name!, websiteUrl: values.websiteUrl! });
    // The store, integration and key are committed. Follow-up steps are best effort: a failure
    // here must never hide the one-time secret or invite a retry that creates a duplicate store.
    try {
      await setActiveStore(db, session.sessionId, res.store.id);
      revalidatePath("/app", "layout");
    } catch (followUp) {
      console.error("[connect] post-commit step failed", followUp);
    }
    return { ok: true, storeId: res.store.id, secret: res.secret, siteId: res.integration.publicSiteId };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function publishStoreAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = String(fd.get("storeId") ?? "");
    await publishStore(await getDb(), ctx, storeId);
    revalidatePath(`/app/stores/${storeId}`);
    return { ok: true, message: "Store published." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function rotateKeyAction(_prev: CredentialsState, fd: FormData): Promise<CredentialsState> {
  try {
    const { ctx } = await requireContext();
    const storeId = String(fd.get("storeId") ?? "");
    const { secret } = await rotateServerKey(await getDb(), ctx, storeId);
    revalidatePath(`/app/stores/${storeId}`);
    return { ok: true, secret, storeId, message: "New key issued. The previous key no longer works." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function reconnectAction(_prev: CredentialsState, fd: FormData): Promise<CredentialsState> {
  try {
    const { ctx } = await requireContext();
    const storeId = String(fd.get("storeId") ?? "");
    const { secret } = await reconnectIntegration(await getDb(), ctx, storeId);
    revalidatePath(`/app/stores/${storeId}`);
    return { ok: true, secret, storeId, message: "Reconnect started. Send an event with the new key to finish." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function disconnectAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = String(fd.get("storeId") ?? "");
    if (fd.get("confirm") !== "DISCONNECT") {
      return { ok: false, message: 'Type DISCONNECT to confirm.', fieldErrors: { confirm: 'Type DISCONNECT to confirm.' } };
    }
    await disconnectIntegration(await getDb(), ctx, storeId);
    revalidatePath(`/app/stores/${storeId}`);
    return { ok: true, message: "Disconnected. Events from this store are no longer accepted." };
  } catch (e) {
    return toFormState(e);
  }
}

/** Store switcher: verifies the store belongs to the tenant before remembering it. */
export async function switchStoreAction(fd: FormData): Promise<void> {
  const { session, ctx } = await requireContext();
  const storeId = String(fd.get("storeId") ?? "");
  const db = await getDb();
  try {
    await getStore(db, ctx, storeId);
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") redirect("/app/stores");
    throw e;
  }
  await setActiveStore(db, session.sessionId, storeId);
  revalidatePath("/app", "layout");
  redirect(`/app/stores/${storeId}`);
}
