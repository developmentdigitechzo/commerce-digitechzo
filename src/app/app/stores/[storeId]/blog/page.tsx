import Link from "next/link";
import { listPosts } from "@/server/modules/blog";
import { can } from "@/server/tenancy/permissions";
import { BLOG_STATUSES, type BlogStatus } from "@/server/db/schema-blog";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { blogPageContext } from "./guard";

export const metadata = { title: "Blog" };

const LABEL: Record<BlogStatus | "all", string> = { all: "All", draft: "Drafts", published: "Published", archived: "Archived" };
const TONE = { draft: "neutral", published: "success", archived: "outline" } as const;
const STATUS_TEXT = { draft: "Draft. Not public.", published: "Published", archived: "Archived. Not public." } as const;

export default async function BlogListPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { storeId } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { ctx, db, store, crumbs, blocked } = await blogPageContext(storeId, "Blog");
  if (blocked) return blocked;
  const raw = one(sp.status);
  const filter = (BLOG_STATUSES as readonly string[]).includes(raw) ? (raw as BlogStatus) : "all";
  const result = await listPosts(db, ctx, store.id, { status: filter === "all" ? undefined : filter, page: Number.parseInt(one(sp.page), 10) || 1 });
  const href = (f: BlogStatus | "all", page = 1) => `/app/stores/${store.id}/blog?${f === "all" ? "" : `status=${f}&`}${page > 1 ? `page=${page}` : ""}`.replace(/[?&]$/, "");
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Blog"
        description="Write posts for your storefront blog. A post is visible to shoppers only after it is published."
        actions={<ButtonLink href={`/app/stores/${store.id}/blog/new`} data-testid="blog-new">New post</ButtonLink>}
      />
      <nav aria-label="Filter posts" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {(["all", ...BLOG_STATUSES] as const).map((f) => (
          <Link key={f} href={href(f)} aria-current={f === filter ? "true" : undefined} className={cx("inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm md:min-h-9", f === filter ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50")}>
            {LABEL[f]}
          </Link>
        ))}
      </nav>
      {result.rows.length === 0 ? (
        <EmptyState title={filter === "all" ? "No posts yet" : "No posts here"} body={filter === "all" ? "Write your first post: a story, a guide or an announcement for your customers." : "Try another filter."} action={filter === "all" ? <ButtonLink href={`/app/stores/${store.id}/blog/new`}>Write a post</ButtonLink> : undefined} />
      ) : (
        <Card>
          <ul className="divide-y divide-graphite-200" data-testid="blog-posts">
            {result.rows.map((p) => (
              <li key={p.id} data-testid="blog-row">
                <Link href={`/app/stores/${store.id}/blog/${p.id}`} className="flex min-h-14 flex-col gap-1 px-4 py-3 hover:bg-graphite-50 md:flex-row md:items-center md:justify-between">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-graphite-900">{p.title}</span>
                    <span className="block text-xs text-graphite-500">
                      {p.origin === "template" ? "Template draft · " : p.origin === "ai" ? "AI draft · " : ""}Edited {formatDateTime(p.updatedAt, store.timezone)}
                    </span>
                  </span>
                  <span className="shrink-0"><Badge tone={TONE[p.status]}>{STATUS_TEXT[p.status]}</Badge></span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-graphite-200 px-4 py-3 text-sm">
            <span className="text-graphite-700">{result.total} {result.total === 1 ? "post" : "posts"} · page {result.page} of {result.totalPages}</span>
            <div className="flex gap-2">
              {result.page > 1 ? <Link href={href(filter, result.page - 1)} className={buttonClass("secondary", undefined, "sm")}>Previous</Link> : null}
              {result.page < result.totalPages ? <Link href={href(filter, result.page + 1)} className={buttonClass("secondary", undefined, "sm")}>Next</Link> : null}
            </div>
          </div>
        </Card>
      )}
      {!can(ctx.role, "blog.publish") && <p className="mt-4 text-xs text-graphite-500">Your role can write drafts. Owners and admins publish them.</p>}
    </>
  );
}
