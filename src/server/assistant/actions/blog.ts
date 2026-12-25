import { z } from "zod";
import { draftBlogPost } from "@/server/modules/blog-draft";
import { findPostByRef, listPosts, publishPost } from "@/server/modules/blog";
import { BLOG_STATUSES } from "@/server/db/schema-blog";
import { defineAction, type ActionEnv, type ActionModule } from "../types";
import { clarify, notAvailable, q, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");

async function resolvePost(env: ActionEnv, storeId: string, ref: string) {
  const hit = await findPostByRef(env.db, env.ctx, storeId, ref);
  if (!hit) return notAvailable(`I could not find a blog post matching ${q(ref)}. Ask me to list your blog posts to see them.`, ["List my blog posts"]);
  return hit;
}

export const blogActions: ActionModule = {
  module: "blog",
  actions: [
    defineAction({
      name: "blog.list",
      title: "Reading blog posts",
      description: "Lists the store's blog posts with their status (draft, published, archived). Optionally filter by status.",
      input: z.object({ status: z.enum(BLOG_STATUSES).optional(), store }),
      permission: "blog.write",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const r = await listPosts(env.db, env.ctx, s.id, { status: input.status });
        return {
          status: "done",
          summary: r.total === 0 ? `${s.name} has no ${input.status ?? ""} blog posts yet.`.replace("  ", " ") : `${s.name} has ${r.total} blog ${r.total === 1 ? "post" : "posts"}${input.status ? ` (${input.status})` : ""}. Showing the latest ${r.rows.length}.`,
          cards: [
            {
              kind: "list",
              title: "Blog posts",
              items: r.rows.map((p) => ({ primary: p.title, secondary: p.status === "published" ? "Published" : p.status === "draft" ? "Draft, not public" : "Archived, not public", href: storeHref(s, `/blog/${p.id}`) })),
              empty: "No blog posts yet.",
              href: storeHref(s, "/blog"),
              hrefLabel: "Open the blog",
            },
          ],
          data: { total: r.total, posts: r.rows.map((p) => ({ title: p.title, status: p.status })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "blog.draft",
      title: "Creating a blog draft",
      description:
        "Creates a DRAFT blog post from a title and the merchant's own points. It is never published and nothing becomes visible to shoppers. Without an AI key it builds a plain template from the typed points; with the merchant's own AI key it writes a fuller draft the merchant must review.",
      input: z.object({
        title: z.string().trim().min(2).max(140),
        points: z.array(z.string().trim().min(1).max(300)).max(8).optional().describe("The facts or points the post should cover, in the merchant's words."),
        useAi: z.boolean().optional().describe("True when the merchant asks for an AI-written draft."),
        store,
      }),
      permission: "blog.write",
      risk: "write",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        if (input.useAi && !input.points?.length) return clarify("What should the post cover? Give me a few points in your own words and I will draft it.");
        const r = await draftBlogPost(env.db, env.ctx, s.id, { title: input.title, points: input.points, mode: input.useAi ? "ai" : "template", requestId: env.idempotencyKey });
        const how = r.source === "ai" ? "an AI draft written from your points with your own AI key" : "a plain template built only from what you typed (no AI was used)";
        return {
          status: "done",
          summary: `Done: I saved ${q(r.title)} as a DRAFT, ${how}. It is not visible to shoppers. Please read and edit it before publishing.${r.note ? ` ${r.note}` : ""}${r.warnings.length ? ` Check before publishing: ${r.warnings.join(" ")}` : ""}`,
          cards: [{ kind: "link", title: "Blog draft", href: storeHref(s, `/blog/${r.postId}`), label: "Open the draft" }],
          data: { postId: r.postId, source: r.source, status: "draft" },
          target: { type: "blog_post", id: r.postId, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "blog.publish",
      title: "Publishing a blog post",
      description: "Publishes a draft blog post so shoppers can read it on the storefront blog. The merchant is asked to confirm first.",
      input: z.object({ post: z.string().trim().min(1).max(140).describe("Title or address of the post."), store }),
      permission: "blog.publish",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolvePost(env, s.id, input.post);
        if (p.status !== "draft") return notAvailable(`${q(p.title)} is ${p.status}, so it cannot be published from here. Open it in the blog to change it.`);
        return {
          title: "Publish this blog post?",
          lines: ["Shoppers will be able to read it on your storefront blog.", "Search engines may list it. Please read the post first."],
          target: `${q(p.title)} on ${s.name}`,
          confirmLabel: "Publish post",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const p = await resolvePost(env, s.id, input.post);
        const row = await publishPost(env.db, env.ctx, s.id, p.id);
        return {
          status: "done",
          summary: `Done: ${q(row.title)} is published on the blog of ${s.name}.`,
          cards: [{ kind: "link", title: "Blog post published", href: storeHref(s, `/blog/${row.id}`), label: "Open the post" }],
          data: { postId: row.id, status: row.status },
          target: { type: "blog_post", id: row.id, storeId: s.id },
        };
      },
    }),
  ],
};
