"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { createRedirect, deleteRedirect, redirectNotes, upsertSeoMeta } from "@/server/modules/seo";
import { SEO_ENTITY_TYPES } from "@/server/db/schema-seo";
import { formValues, toFormState, type FormState } from "./result";

const page = (storeId: string) => `/app/stores/${storeId}/seo`;

export async function saveSeoAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "entityType", "entityId", "metaTitle", "metaDescription", "robots", "canonicalUrl", "ogTitle", "ogDescription", "ogImageUrl"]);
  try {
    const { ctx } = await requireContext();
    const entityType = SEO_ENTITY_TYPES.find((t) => t === values.entityType);
    if (!entityType) return { ok: false, message: "Unknown page type.", values };
    await upsertSeoMeta(await getDb(), ctx, values.storeId!, {
      entityType,
      entityId: values.entityId ? values.entityId : null,
      metaTitle: values.metaTitle!,
      metaDescription: values.metaDescription!,
      robots: values.robots === "noindex" ? "noindex" : "index",
      canonicalUrl: values.canonicalUrl!.trim() || null,
      ogTitle: values.ogTitle!,
      ogDescription: values.ogDescription!,
      ogImageUrl: values.ogImageUrl!.trim() || null,
    });
    revalidatePath(page(values.storeId!));
    return { ok: true, message: "Search settings saved.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function createRedirectAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "fromPath", "toPath", "status"]);
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const row = await createRedirect(db, ctx, values.storeId!, { fromPath: values.fromPath!, toPath: values.toPath!, status: values.status === "302" ? 302 : 301 });
    const notes = await redirectNotes(db, { id: row.storeId, tenantId: row.tenantId }, row);
    revalidatePath(page(values.storeId!));
    return { ok: true, message: ["Redirect added.", ...notes].join(" ") };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function deleteRedirectAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "redirectId"]);
  try {
    const { ctx } = await requireContext();
    await deleteRedirect(await getDb(), ctx, values.storeId!, values.redirectId!);
    revalidatePath(page(values.storeId!));
    return { ok: true, message: "Redirect removed." };
  } catch (e) {
    return toFormState(e, values);
  }
}
