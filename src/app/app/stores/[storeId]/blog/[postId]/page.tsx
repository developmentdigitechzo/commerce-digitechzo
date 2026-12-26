import { notFound } from "next/navigation";
import { getPost } from "@/server/modules/blog";
import { listCoverChoices } from "@/server/modules/media";
import { canonicalOriginForStore } from "@/server/modules/domains";
import { isDomainError } from "@/server/modules/errors";
import { can } from "@/server/tenancy/permissions";
import { Badge, PageHeader } from "@/components/ui";
import { ShopFront } from "@/components/studio/scenes";
import { formatDateTime } from "@/lib/format";
import { PostEditor } from "../post-editor";
import { StatusPanel } from "../status-panel";
import { blogPageContext } from "../guard";

export const metadata = { title: "Edit blog post" };

export default async function EditPostPage({ params, searchParams }: { params: Promise<{ storeId: string; postId: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { storeId, postId } = await params;
  const { saved } = await searchParams;
  const { ctx, db, store, crumbs, blocked } = await blogPageContext(storeId, "Edit post", "Edit post");
  if (blocked) return blocked;
  const post = await getPost(db, ctx, store.id, postId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const [covers, origin] = await Promise.all([listCoverChoices(db, ctx, store.id), canonicalOriginForStore(db, store)]);
  const canPublish = can(ctx.role, "blog.publish");
  const ops = post.status === "draft" ? (["publish", "archive"] as const) : post.status === "published" ? (["unpublish", "archive"] as const) : (["restore"] as const);
  const allowed = ops.filter((o) => (o === "restore" ? true : canPublish));
  const statusText = post.status === "published" ? "Published. Visible to shoppers." : post.status === "draft" ? "Draft. Not visible to shoppers." : "Archived. Not visible to shoppers.";
  return (
    <>
      <PageHeader breadcrumb={crumbs} title={post.title || "Untitled post"} description={`Last edited ${formatDateTime(post.updatedAt, store.timezone)}.`} />
      <div className="hue-violet grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 max-w-3xl">
          {post.status === "archived" ? (
            <p className="rounded-[var(--radius-card)] bg-hue-soft p-5 text-base text-graphite-700">This post is archived. Restore it as a draft to edit it.</p>
          ) : (
            <PostEditor
              storeId={store.id}
              postId={post.id}
              covers={covers}
              slugLocked={post.publishedAt !== null}
              previewHref={`/app/stores/${store.id}/preview/blog/${post.slug}`}
              publicUrlBase={origin ?? ""}
              notice={saved && post.status === "draft" ? "Draft created. Nothing is visible to shoppers until you publish it." : undefined}
              initial={{ title: post.title, slug: post.slug, excerpt: post.excerpt, body: post.body, seoTitle: post.seoTitle, seoDescription: post.seoDescription, coverMediaId: post.coverMediaId ?? "" }}
            />
          )}
        </div>
        <aside aria-label="Status">
          <div className={`${post.status === "published" ? "hue-green" : "hue-marigold"} overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:sticky lg:top-20`}>
            <div className="flex justify-center bg-hue-soft pt-4">
              <ShopFront state={post.status === "published" ? "open" : "closed"} className="h-32" />
            </div>
            <div className="flex flex-col gap-4 p-5">
              <div>
                <Badge tone={post.status === "published" ? "success" : post.status === "draft" ? "neutral" : "outline"}>{post.status === "published" ? "Published" : post.status === "draft" ? "Draft" : "Archived"}</Badge>
                <p className="mt-2 text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900" data-testid="blog-status-text">{statusText}</p>
                {post.publishedAt && <p className="text-xs text-graphite-500">First published {formatDateTime(post.publishedAt, store.timezone)}.</p>}
              </div>
              {allowed.length > 0 ? <StatusPanel storeId={store.id} postId={post.id} ops={[...allowed]} /> : <p className="text-xs text-graphite-500">Only owners and admins can publish, unpublish or archive posts.</p>}
              {post.status !== "published" && <p className="text-xs text-graphite-500">Remember to save your changes before you publish.</p>}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
