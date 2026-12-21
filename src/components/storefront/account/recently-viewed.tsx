"use client";

/**
 * Recently viewed products. The list of slugs lives ONLY in this browser (localStorage, per store, max 8);
 * nothing is tracked on the server. Names, prices and stock are fetched fresh, so they are never stale.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatMinor } from "@/lib/money";
import { buyerProductCardsAction } from "@/server/actions/buyer";
import type { PublicProductCard } from "@/server/modules/storefront";
import { monogram } from "../parts";

const MAX = 8;
const key = (slug: string) => `dtz-recent:v1:${slug}`;

function read(slug: string): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(key(slug)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function RecentlyViewed({ slug, basePath, current }: { slug: string; basePath: string; current?: string }) {
  const [items, setItems] = useState<PublicProductCard[]>([]);
  useEffect(() => {
    let cancelled = false;
    const before = read(slug);
    if (current) {
      try {
        window.localStorage.setItem(key(slug), JSON.stringify([current, ...before.filter((s) => s !== current)].slice(0, MAX)));
      } catch {
        /* storage blocked: nothing is remembered */
      }
    }
    const others = before.filter((s) => s !== current);
    if (others.length === 0) return;
    void buyerProductCardsAction({ slug, slugs: others })
      .then((res) => {
        if (!cancelled && res.ok) setItems(res.data.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slug, current]);

  if (items.length === 0) return null;
  return (
    <section aria-labelledby="recently-viewed" className="border-t border-sf-border pt-8" data-testid="recently-viewed">
      <h2 id="recently-viewed" className="font-sf-display text-2xl text-sf-text">Recently viewed</h2>
      <p className="mt-1 text-xs text-sf-muted">Kept on this device only.</p>
      <ul className="-mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0">
        {items.map((p) => (
          <li key={p.slug} className="w-36 shrink-0 snap-start sm:w-auto">
            <Link href={`${basePath}/products/${p.slug}`} className="block rounded-sf">
              <span className="flex aspect-[4/5] w-full items-center justify-center rounded-sf border border-sf-border bg-sf-surface font-sf-display text-3xl text-sf-accent-text/70" aria-hidden="true">{monogram(p.name)}</span>
              <span className="mt-2 block break-words text-sm font-medium text-sf-text">{p.name}</span>
              <span className="block text-sm tabular-nums text-sf-text">
                {p.hasPriceRange && <span className="mr-1 text-sf-muted">From</span>}
                {formatMinor(p.priceMinor, p.currency)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
