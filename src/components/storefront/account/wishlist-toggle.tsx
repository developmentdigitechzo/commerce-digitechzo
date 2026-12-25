"use client";

/**
 * Heart button on product cards and the product page. The page HTML is the same for everyone (nothing
 * personal is rendered on the server); after it loads, one request per page asks the server which products the
 * signed-in buyer has saved. Not signed in: the button leads to sign-in. The server re-checks every change.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/icons";
import { buyerWishlistStateAction, buyerWishlistToggleAction } from "@/server/actions/buyer";

interface WishState {
  loaded: boolean;
  signedIn: boolean;
  slugs: ReadonlySet<string>;
}
const EMPTY: WishState = { loaded: false, signedIn: false, slugs: new Set() };
const stores = new Map<string, { state: WishState; loading: boolean; listeners: Set<() => void> }>();

function storeFor(slug: string) {
  let s = stores.get(slug);
  if (!s) {
    s = { state: EMPTY, loading: false, listeners: new Set() };
    stores.set(slug, s);
  }
  return s;
}
function publish(slug: string, state: WishState) {
  const s = storeFor(slug);
  s.state = state;
  for (const l of s.listeners) l();
}
function ensureLoaded(slug: string) {
  const s = storeFor(slug);
  if (s.state.loaded || s.loading) return;
  s.loading = true;
  void buyerWishlistStateAction({ slug })
    .then((res) => publish(slug, res.ok ? { loaded: true, signedIn: res.data.signedIn, slugs: new Set(res.data.slugs) } : { ...EMPTY, loaded: true }))
    .catch(() => publish(slug, { ...EMPTY, loaded: true }))
    .finally(() => {
      s.loading = false;
    });
}

export function useWishlist(slug: string): WishState {
  const state = useSyncExternalStore(
    (cb) => {
      const s = storeFor(slug);
      s.listeners.add(cb);
      return () => s.listeners.delete(cb);
    },
    () => storeFor(slug).state,
    () => EMPTY,
  );
  useEffect(() => ensureLoaded(slug), [slug]);
  return state;
}

export function WishlistToggle({ slug, productSlug, productName, loginHref, variant = "card" }: { slug: string; productSlug: string; productName: string; loginHref: string; variant?: "card" | "page" }) {
  const state = useWishlist(slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = state.slugs.has(productSlug);

  async function toggle() {
    if (busy) return;
    if (state.loaded && !state.signedIn) {
      window.location.assign(loginHref);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await buyerWishlistToggleAction({ slug, productSlug, on: !on });
      if (res.ok) {
        const next = new Set(storeFor(slug).state.slugs);
        if (res.data.on) next.add(productSlug);
        else next.delete(productSlug);
        publish(slug, { loaded: true, signedIn: true, slugs: next });
      } else if (res.code === "unauthenticated") window.location.assign(loginHref);
      else setError(res.message);
    } catch {
      setError("Could not update your wishlist. Try again.");
    }
    setBusy(false);
  }

  const label = on ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`;
  if (variant === "page") {
    return (
      <div className="flex flex-col gap-1">
        <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} data-testid="wishlist-toggle" className="inline-flex min-h-12 items-center justify-center gap-2 self-start rounded-full bg-sf-surface px-5 text-base font-semibold text-sf-text transition-transform duration-200 ease-spring active:scale-90 disabled:opacity-60 motion-reduce:transform-none">
          <Icon key={String(on)} name="wishlist" size="md" className={on ? "animate-pop fill-current text-sf-primary" : ""} />
          {on ? "Saved to wishlist" : "Save to wishlist"}
        </button>
        <span aria-live="polite" className="text-sm text-sf-text">{error}</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={on}
      aria-label={label}
      title={error ?? label}
      data-testid="wishlist-heart"
      className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--sf-bg)_86%,transparent)] text-sf-primary transition-transform duration-200 ease-spring hover:scale-110 active:scale-75 disabled:opacity-60 motion-reduce:transform-none"
    >
      <Icon key={String(on)} name="wishlist" size="md" className={on ? "animate-pop fill-current text-sf-primary" : ""} />
    </button>
  );
}
