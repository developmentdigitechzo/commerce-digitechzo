"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { reapplyStorefrontDefaults, updateStorePage, updateStorefrontTheme } from "@/server/modules/storefront-admin";
import { SECTION_KEYS } from "@/lib/storefront-themes";
import { formValues, toFormState, type FormState } from "./result";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** Thin: resolve context, call the module (which authorizes and tenant-scopes), map errors to form state. */
export async function saveThemeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "preset", "tagline", "announcement", ...SECTION_KEYS.flatMap((k) => [`show_${k}`, `order_${k}`])]);
  try {
    const { ctx } = await requireContext();
    // Sections arrive as show_<key> checkboxes and order_<key> numbers; order decides position.
    const sections = SECTION_KEYS.map((key, i) => ({
      key,
      visible: fd.get(`show_${key}`) === "on",
      order: Number.parseInt(str(fd, `order_${key}`), 10) || i + 1,
      i,
    }))
      .sort((a, b) => a.order - b.order || a.i - b.i)
      .map(({ key, visible }) => ({ key, visible }));
    await updateStorefrontTheme(await getDb(), ctx, values.storeId!, {
      preset: values.preset as never,
      tagline: values.tagline!,
      announcement: values.announcement!,
      sections,
    });
    revalidatePath(`/app/stores/${values.storeId}/storefront`);
    return { ok: true, message: "Storefront settings saved.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function savePageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "pageId", "title", "body", "published"]);
  try {
    const { ctx } = await requireContext();
    await updateStorePage(await getDb(), ctx, values.storeId!, values.pageId!, {
      title: values.title!,
      body: values.body!,
      published: fd.get("published") === "on",
    });
    revalidatePath(`/app/stores/${values.storeId}/storefront`);
    return { ok: true, message: fd.get("published") === "on" ? "Saved and published." : "Saved. This page is not published.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function reapplyDefaultsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = str(fd, "storeId");
    const r = await reapplyStorefrontDefaults(await getDb(), ctx, storeId);
    revalidatePath(`/app/stores/${storeId}/storefront`);
    const added = r.categories + r.pages + (r.theme ? 1 : 0);
    return { ok: true, message: added === 0 ? "Nothing was missing." : `Restored ${added} missing default${added === 1 ? "" : "s"}.` };
  } catch (e) {
    return toFormState(e);
  }
}
