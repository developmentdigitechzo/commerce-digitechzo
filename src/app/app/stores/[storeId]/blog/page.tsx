import Link from "@/components/link";
import { listPosts } from "@/server/modules/blog";
import { can } from "@/server/tenancy/permissions";
import { BLOG_STATUSES, type BlogStatus } from "@/server/db/schema-blog";
import { Badge, ButtonLink, Chip, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { Scene } from "@/components/art";
import { formatDateTime } from "@/lib/format";
import { blogPageContext } from "./guard";

export const metadata = { title: "Blog" };

const COVER_HUES = ["hue-violet", "hue-coral", "hue-sky", "hue-marigold", "hue-green", "hue-pink"];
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
      <nav aria-label="Filter posts" className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
        {(["all", ...BLOG_STATUSES] as const).map((f) => (
          <Chip key={f} href={href(f)} active={f === filter}>
            {LABEL[f]}
          </Chip>
        ))}
      </nav>
      {result.rows.length === 0 ? (
        <EmptyState title={filter === "all" ? "No posts yet" : "No posts here"} body={filter === "all" ? "Write your first post: a story, a guide or an announcement for your customers." : "Try another filter."} action={filter === "all" ? <ButtonLink href={`/app/stores/${store.id}/blog/new`}>Write a post</ButtonLink> : undefined} />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="blog-posts">
            {result.rows.map((p, i) => (
              <li key={p.id} data-testid="blog-row" className={COVER_HUES[i % COVER_HUES.length]}>
                <Link
                  href={`/app/stores/${store.id}/blog/${p.id}`}
                  className={cx(
                    "group/post flex h-full flex-col overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 transition-transform duration-300 ease-spring hover:-translate-y-1.5 hover:-rotate-1 active:scale-[0.98]",
                    p.status === "archived" && "opacity-80",
                  )}
                >
                  {/* Magazine cover drawn from the first letter of the title */}
                  <span aria-hidden="true" className={cx("relative flex h-40 items-end overflow-hidden px-5", p.status === "published" ? "bg-hue" : "bg-hue-soft")}>
                    <span className="translate-y-5 text-[11rem] font-black leading-[0.8] tracking-[-0.08em] text-navy-900 transition-transform duration-500 ease-spring group-hover/post:translate-y-1">{(p.title.trim()[0] ?? "?").toUpperCase()}</span>
                    <span className="absolute right-4 top-4 rounded-2xl bg-white p-1.5 shadow-e2">
                      <Scene name="writing" className="h-14" />
                    </span>
                  </span>
                  <span className="flex flex-1 flex-col gap-3 p-5">
                    <span className="line-clamp-3 break-words text-xl font-bold leading-6 tracking-[-0.025em] text-navy-900">{p.title}</span>
                    <span className="mt-auto flex flex-col items-start gap-2">
                      <Badge tone={TONE[p.status]}>{STATUS_TEXT[p.status]}</Badge>
                      <span className="text-xs text-graphite-600">
                        {p.origin === "template" ? "Template draft · " : p.origin === "ai" ? "AI draft · " : ""}Edited {formatDateTime(p.updatedAt, store.timezone)}
                      </span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-5 text-sm">
            <span className="text-graphite-700">{result.total} {result.total === 1 ? "post" : "posts"} · page {result.page} of {result.totalPages}</span>
            <div className="flex gap-2">
              {result.page > 1 ? <Link href={href(filter, result.page - 1)} className={buttonClass("secondary", undefined, "sm")}>Previous</Link> : null}
              {result.page < result.totalPages ? <Link href={href(filter, result.page + 1)} className={buttonClass("secondary", undefined, "sm")}>Next</Link> : null}
            </div>
          </div>
        </>
      )}
      {!can(ctx.role, "blog.publish") && <p className="mt-4 text-xs text-graphite-500">Your role can write drafts. Owners and admins publish them.</p>}
    </>
  );
}
