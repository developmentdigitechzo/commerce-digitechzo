"use client";

import Link from "@/components/link";
import { Icon } from "@/components/icons";
import { useCart } from "@/lib/cart-storage";

/** Header cart button. The count comes from the browser cart only; prices are never shown here. */
export function CartLink({ slug, href }: { slug: string; href: string }) {
  const { count } = useCart(slug);
  return (
    <Link
      href={href}
      data-testid="cart-link"
      data-cart-target
      aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart, empty"}
      className="relative inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-sf-text transition-transform duration-200 ease-spring hover:bg-sf-surface active:scale-90"
    >
      <Icon name="orders" size="md" key={count} className={count > 0 ? "animate-pop" : ""} />
      {count > 0 && (
        <span key={`n${count}`} className="on-primary inline-flex min-w-5 animate-pop items-center justify-center rounded-full bg-sf-primary px-1.5 text-xs font-bold tabular-nums text-sf-on-primary" data-testid="cart-count">
          {count}
        </span>
      )}
    </Link>
  );
}
