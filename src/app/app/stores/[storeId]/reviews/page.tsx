import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listReviewsForModeration } from "@/server/modules/reviews";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, Card, EmptyState, PageHeader, buttonClass, cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { ModerateForm } from "./moderate-form";

export const metadata = { title: "Reviews" };

const FILTERS = ["pending", "approved", "hidden", "all"] as const;
type Filter = (typeof FILTERS)[number];
const LABEL: Record<Filter, string> = { pending: "Waiting for you", approved: "Published", hidden: "Hidden", all: "All" };
const STATUS_TEXT = { pending: "Waiting for your check. Not public.", approved: "Published on the product page.", hidden: "Hidden. Not public." } as const;

export default async function ReviewsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { storeId } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Reviews" }];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;
  if (store.mode !== "native") {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Reviews" />
        <EmptyState title="Reviews are for stores created here" body="A connected store keeps its reviews on its own platform." action={back} />
      </>
    );
  }
  if (!can(ctx.role, "reviews.moderate")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Reviews" />
        <EmptyState title="You do not have access to reviews" body="Ask your workspace owner or an admin to change your role." action={back} />
      </>
    );
  }
  const raw = one(sp.status);
  const filter: Filter = (FILTERS as readonly string[]).includes(raw) ? (raw as Filter) : "pending";
  const result = await listReviewsForModeration(db, ctx, store.id, { status: filter === "all" ? undefined : filter, page: Number.parseInt(one(sp.page), 10) || 1 });
  const href = (f: Filter, page = 1) => `/app/stores/${store.id}/reviews?status=${f}${page > 1 ? `&page=${page}` : ""}`;
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Reviews"
        description="Only customers whose order was delivered can review a product. A review appears on your storefront only after you approve it."
      />
      <nav aria-label="Filter reviews" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={href(f)}
            aria-current={f === filter ? "true" : undefined}
            className={cx(
              "inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm md:min-h-9",
              f === filter ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50",
            )}
          >
            {LABEL[f]}
            {f === "pending" && result.pendingCount > 0 ? ` (${result.pendingCount})` : ""}
          </Link>
        ))}
      </nav>
      {result.rows.length === 0 ? (
        <EmptyState
          title={filter === "pending" ? "No reviews are waiting" : "No reviews here"}
          body={filter === "pending" ? "New reviews from customers with a delivered order will appear here for your check." : "Try another filter."}
        />
      ) : (
        <Card>
          <ul className="divide-y divide-graphite-200" data-testid="reviews-list">
            {result.rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-start md:justify-between" data-testid="review-row">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-graphite-900">
                    <span aria-label={`${r.rating} out of 5 stars`}>{r.rating} / 5</span> · {r.productName}
                  </p>
                  <p className="mt-0.5 text-xs text-graphite-500">
                    {r.displayName} · {formatDateTime(r.updatedAt, store.timezone)}
                  </p>
                  {r.body ? <p className="mt-2 whitespace-pre-line break-words text-sm text-graphite-800">{r.body}</p> : <p className="mt-2 text-sm text-graphite-500">Rating only, no text.</p>}
                  <p className="mt-2 text-xs text-graphite-700" data-testid="review-status">{STATUS_TEXT[r.status]}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {r.status !== "approved" && <ModerateForm storeId={store.id} reviewId={r.id} decision="approved" />}
                  {r.status !== "hidden" && <ModerateForm storeId={store.id} reviewId={r.id} decision="hidden" />}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-graphite-200 px-4 py-3 text-sm">
            <span className="text-graphite-700">
              {result.total} {result.total === 1 ? "review" : "reviews"} · page {result.page} of {result.totalPages}
            </span>
            <div className="flex gap-2">
              {result.page > 1 ? <Link href={href(filter, result.page - 1)} className={buttonClass("secondary", undefined, "sm")}>Previous</Link> : null}
              {result.page < result.totalPages ? <Link href={href(filter, result.page + 1)} className={buttonClass("secondary", undefined, "sm")}>Next</Link> : null}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
