import "server-only";
import Link from "@/components/link";
import { formatDateTime } from "@/lib/format";
import { getBuyer } from "@/server/auth/buyer-session";
import { getDb } from "@/server/db/client";
import type { Store } from "@/server/db/schema";
import { getMyReviewState, listPublicReviews } from "@/server/modules/reviews";
import type { SfContext } from "../parts";
import { ReviewForm } from "./forms";
import { RecentlyViewed } from "./recently-viewed";

function Stars({ rating }: { rating: number }) {
  const full = Math.round(rating);
  return (
    <span className="text-sf-primary" role="img" aria-label={`${rating} out of 5 stars`}>
      <span aria-hidden="true">{"★".repeat(full)}<span className="text-sf-border">{"★".repeat(5 - full)}</span></span>
    </span>
  );
}

/**
 * Below the product: approved reviews (real ones only; no average without a review), the review form for
 * a signed-in buyer whose order of this product was delivered, and the shopper's recently viewed products.
 */
export async function ProductExtras({ ctx, store, productSlug, timezone }: { ctx: SfContext; store: Store; productSlug: string; timezone: string | null }) {
  const db = await getDb();
  const [reviews, buyer] = await Promise.all([listPublicReviews(db, store, productSlug), getBuyer(store)]);
  const mine = buyer ? await getMyReviewState(db, buyer, productSlug) : null;
  const loginHref = ctx.href(`/account/login?next=${encodeURIComponent(`/products/${productSlug}`)}`);
  return (
    <>
      <section id="reviews" className="mt-12 rounded-[calc(var(--sf-radius)*1.4)] bg-sf-surface px-5 py-7 sm:px-10 sm:py-10" aria-labelledby="reviews-title" data-testid="reviews">
        <h2 id="reviews-title" className="font-sf-display text-2xl text-sf-text">Customer reviews</h2>
        {reviews.average !== null ? (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-sf-text" data-testid="review-average">
            <Stars rating={reviews.average} />
            <span>
              {reviews.average.toFixed(1)} out of 5, from {reviews.count} {reviews.count === 1 ? "review" : "reviews"}
            </span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-sf-muted" data-testid="reviews-empty">No reviews yet.</p>
        )}
        {reviews.items.length > 0 && (
          <ul className="mt-5 flex flex-col divide-y divide-sf-border" data-testid="review-list">
            {reviews.items.map((r, i) => (
              <li key={i} className="py-4">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Stars rating={r.rating} />
                  <span className="font-medium text-sf-text">{r.displayName}</span>
                  <span className="text-sf-muted">Verified purchase · {formatDateTime(r.createdAt, timezone)}</span>
                </p>
                {r.body && <p className="mt-2 whitespace-pre-line break-words text-sm text-sf-text">{r.body}</p>}
              </li>
            ))}
          </ul>
        )}
        {reviews.count > reviews.items.length && <p className="mt-2 text-xs text-sf-muted">Showing the {reviews.items.length} most recent reviews.</p>}

        <div className="mt-6 max-w-xl">
          {!buyer && (
            <p className="text-sm text-sf-muted">
              Bought this? <Link href={loginHref} className="inline-flex min-h-11 items-center font-medium text-sf-text underline">Sign in to review it</Link>
            </p>
          )}
          {buyer && mine && !mine.eligible && !mine.review && (
            <p className="text-sm text-sf-muted" data-testid="review-not-eligible">You can review this product after an order of it has been delivered to you.</p>
          )}
          {buyer && mine && (mine.eligible || mine.review) && (
            <div className="rounded-sf bg-sf-bg p-5">
              <h3 className="font-sf-display text-lg text-sf-text">{mine.review ? "Your review" : "Write a review"}</h3>
              {mine.review && (
                <p className="mt-1 text-sm text-sf-muted" data-testid="my-review-status">
                  {mine.review.status === "approved" ? "Your review is published." : mine.review.status === "hidden" ? "The store has not published your review." : "Waiting for the store to check your review. It is not public yet."}
                </p>
              )}
              {mine.eligible && (
                <div className="mt-4">
                  <ReviewForm slug={ctx.slug} productSlug={productSlug} existing={mine.review ? { rating: mine.review.rating, body: mine.review.body } : null} />
                </div>
              )}
            </div>
          )}
        </div>
      </section>
      <div className="mt-12"><RecentlyViewed slug={ctx.slug} basePath={ctx.basePath} current={productSlug} /></div>
    </>
  );
}
