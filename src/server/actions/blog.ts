"use server";

/** Merchant blog actions. Thin: resolve the session context, call the module (it authorizes and scopes by tenant). */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { archivePost, createPost, publishPost, restorePost, unpublishPost, updatePost } from "@/server/modules/blog";
import { formValues, toFormState, type FormState } from "./result";

const FIELDS = ["storeId", "postId", "title", "slug", "excerpt", "body", "seoTitle", "seoDescription", "coverMediaId"];

export async function savePostAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, FIELDS);
  let createdId: string | null = null;
  let live = false;
  try {
    const { ctx } = await requireContext();
    const input = { title: values.title!, slug: values.slug || undefined, excerpt: values.excerpt!, body: values.body!, seoTitle: values.seoTitle!, seoDescription: values.seoDescription!, coverMediaId: values.coverMediaId || null };
    const db = await getDb();
    if (values.postId) {
      live = (await updatePost(db, ctx, values.storeId!, values.postId, input)).status === "published";
    } else {
      createdId = (await createPost(db, ctx, values.storeId!, input)).id;
    }
    revalidatePath(`/app/stores/${values.storeId}/blog`);
  } catch (e) {
    return toFormState(e, values);
  }
  if (createdId) redirect(`/app/stores/${values.storeId}/blog/${createdId}?saved=1`);
  return { ok: true, message: live ? "Saved. The published post now shows this text to shoppers." : "Draft saved. Nothing changes on your storefront until you publish.", values };
}

const OPS = {
  publish: { run: publishPost, message: "Published. The post is now visible on your storefront blog." },
  unpublish: { run: unpublishPost, message: "Unpublished. The post is a draft again and no longer visible to shoppers." },
  archive: { run: archivePost, message: "Archived. The post is no longer visible to shoppers." },
  restore: { run: restorePost, message: "Restored as a draft. Publish it again when you are ready." },
} as const;

export async function blogTransitionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "postId", "op"]);
  try {
    const { ctx } = await requireContext();
    const op = OPS[values.op as keyof typeof OPS];
    if (!op) return { ok: false, message: "Unknown action." };
    await op.run(await getDb(), ctx, values.storeId!, values.postId!);
    revalidatePath(`/app/stores/${values.storeId}/blog`);
    revalidatePath(`/app/stores/${values.storeId}/blog/${values.postId}`);
    return { ok: true, message: op.message };
  } catch (e) {
    return toFormState(e, values);
  }
}
