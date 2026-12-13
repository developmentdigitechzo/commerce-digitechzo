"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { addCustomDomain, removeDomain, setPrimary, verifyDomain } from "@/server/modules/domains";
import { unpublishStore } from "@/server/modules/stores";
import { formValues, toFormState, type FormState } from "./result";

const page = (storeId: string) => `/app/stores/${storeId}/domains`;

/** Thin: resolve context, call the module (which authorizes and tenant-scopes), map errors to form state. */
export async function addDomainAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "hostname"]);
  const acknowledgeIdn = fd.get("acknowledgeIdn") === "on";
  try {
    const { ctx } = await requireContext();
    const d = await addCustomDomain(await getDb(), ctx, values.storeId!, values.hostname!, { acknowledgeIdn });
    revalidatePath(page(values.storeId!));
    return { ok: true, message: `${d.hostname} was added. Add the DNS records below, then check DNS.` };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function verifyDomainAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "domainId"]);
  try {
    const { ctx } = await requireContext();
    const r = await verifyDomain(await getDb(), ctx, values.domainId!);
    revalidatePath(page(values.storeId!));
    return { ok: r.outcome === "verified", message: r.message };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function removeDomainAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "domainId"]);
  try {
    const { ctx } = await requireContext();
    await removeDomain(await getDb(), ctx, values.domainId!);
    revalidatePath(page(values.storeId!));
    return { ok: true, message: "Domain removed." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function setPrimaryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "domainId"]);
  try {
    const { ctx } = await requireContext();
    await setPrimary(await getDb(), ctx, values.storeId!, values.domainId === "platform" ? "platform" : values.domainId!);
    revalidatePath(page(values.storeId!));
    return { ok: true, message: values.domainId === "platform" ? "The platform address is now the main address." : "Main address updated." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function unpublishStoreAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId"]);
  try {
    const { ctx } = await requireContext();
    await unpublishStore(await getDb(), ctx, values.storeId!);
    revalidatePath(page(values.storeId!));
    revalidatePath(`/app/stores/${values.storeId}`);
    return { ok: true, message: "Your store is no longer published. Shoppers now see “not open yet”." };
  } catch (e) {
    return toFormState(e, values);
  }
}
