"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { useCart } from "@/lib/cart-storage";

/** Header cart button. The count comes from the browser cart only; prices are never shown here. */
export function CartLink({ slug, href }: { slug: string; href: string }) {
  const { count } = useCart(slug);
  return (
    <Link
      href={href}
      data-testid="cart-link"
      aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart, empty"}
      className="relative inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-sf px-2 text-sf-text hover:bg-sf-surface"
    >
      <Icon name="orders" size="md" />
      {count > 0 && (
        <span className="on-primary inline-flex min-w-5 items-center justify-center rounded-full bg-sf-primary px-1.5 text-xs font-medium tabular-nums text-sf-on-primary" data-testid="cart-count">
          {count}
        </span>
      )}
    </Link>
  );
}
