import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listReviewsForModeration } from "@/server/modules/reviews";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { hueFor } from "@/components/commerce/look";
import { ChipRow, Face, Pager, Stars } from "@/components/commerce/pieces";
import { formatDateTime } from "@/lib/format";
import { ModerateForm } from "./moderate-form";

export const metadata = { title: "Reviews" };

const FILTERS = ["pending", "approved", "hidden", "all"] as const;
type Filter = (typeof FILTERS)[number];
const LABEL: Record<Filter, string> = { pending: "Waiting for you", approved: "Published", hidden: "Hidden", all: "All" };
const ICON: Record<Filter, IconName> = { pending: "pending", approved: "star", hidden: "lock", all: "layers" };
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
      <div className="hue-violet">
        <ChipRow
          label="Filter reviews"
          className="mb-5"
          items={FILTERS.map((f) => ({ href: href(f), label: `${LABEL[f]}${f === "pending" && result.pendingCount > 0 ? ` (${result.pendingCount})` : ""}`, icon: ICON[f], active: f === filter }))}
        />
        {result.rows.length === 0 ? (
          <EmptyState
            title={filter === "pending" ? "No reviews are waiting" : "No reviews here"}
            body={filter === "pending" ? "New reviews from customers with a delivered order will appear here for your check." : "Try another filter."}
          />
        ) : (
          <>
            <ul className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="reviews-list">
              {result.rows.map((r) => (
                <li key={r.id} className={cx(hueFor(r.displayName), "relative flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white p-5 shadow-e1")} data-testid="review-row">
                  <span aria-hidden="true" className="absolute -top-3 right-3 select-none font-serif text-[7rem] leading-none text-hue opacity-25">&rdquo;</span>
                  <p className="relative flex items-center gap-2.5">
                    <Stars rating={r.rating} />
                    <span className="font-extrabold text-navy-900" aria-label={`${r.rating} out of 5 stars`} role="img">{r.rating} / 5</span>
                  </p>
                  <p className="relative mt-3 break-words text-sm font-semibold text-hue-ink">{r.productName}</p>
                  {r.body ? <p className="relative mt-1 whitespace-pre-line break-words text-[1.0625rem] leading-7 text-navy-900">{r.body}</p> : <p className="relative mt-1 text-sm text-graphite-700">Rating only, no text.</p>}
                  <div className="mt-auto flex items-center gap-3 pt-4">
                    <Face name={r.displayName} className="h-11 w-11" />
                    <p className="min-w-0 text-sm"><span className="block truncate font-semibold text-navy-900">{r.displayName}</span><span className="block text-xs text-graphite-700">{formatDateTime(r.updatedAt, store.timezone)}</span></p>
                  </div>
                  <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-graphite-700" data-testid="review-status"><Icon name={ICON[r.status]} size="sm" className="text-hue-ink" />{STATUS_TEXT[r.status]}</p>
                  <div className="mt-3 grid grid-flow-col auto-cols-fr gap-2">
                    {r.status !== "hidden" && <ModerateForm storeId={store.id} reviewId={r.id} decision="hidden" />}
                    {r.status !== "approved" && <ModerateForm storeId={store.id} reviewId={r.id} decision="approved" />}
                  </div>
                </li>
              ))}
            </ul>
            <Pager prev={result.page > 1 ? href(filter, result.page - 1) : null} next={result.page < result.totalPages ? href(filter, result.page + 1) : null}>
              {result.total} {result.total === 1 ? "review" : "reviews"} · page {result.page} of {result.totalPages}
            </Pager>
          </>
        )}
      </div>
    </>
  );
}
