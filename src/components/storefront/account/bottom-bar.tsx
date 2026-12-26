"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { useCart } from "@/lib/cart-storage";

/**
 * App-style bottom navigation for phones (hidden from the `md` breakpoint up, where the header has the same links).
 * Five destinations, 56px tall targets, safe-area aware. Uses theme tokens only.
 */
export function StoreBottomBar({ slug, basePath }: { slug: string; basePath: string }) {
  const pathname = usePathname() ?? "";
  const { count } = useCart(slug);
  // The browser path is `/s/<slug>/...` in path mode and `/...` in host mode: compare the part after the base.
  const rel = (basePath && pathname.startsWith(basePath) ? pathname.slice(basePath.length) : pathname) || "/";
  const href = (p: string) => (p === "/" ? basePath || "/" : `${basePath}${p}`);
  const items: { key: string; label: string; icon: IconName; path: string; active: boolean }[] = [
    { key: "home", label: "Home", icon: "home", path: "/", active: rel === "/" },
    { key: "shop", label: "Search", icon: "search", path: "/shop", active: rel.startsWith("/shop") || rel.startsWith("/products") },
    { key: "wishlist", label: "Wishlist", icon: "wishlist", path: "/account/wishlist", active: rel.startsWith("/account/wishlist") },
    { key: "cart", label: "Cart", icon: "orders", path: "/cart", active: rel.startsWith("/cart") || rel.startsWith("/checkout") },
    { key: "account", label: "Account", icon: "account", path: "/account", active: rel.startsWith("/account") && !rel.startsWith("/account/wishlist") },
  ];
  return (
    <nav aria-label="Quick navigation" data-testid="bottom-bar" className="fixed inset-x-0 bottom-0 z-40 rounded-t-[1.5rem] border-t border-sf-border bg-sf-bg pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgb(0_0_0/.18)] md:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              href={href(i.path)}
              aria-current={i.active ? "page" : undefined}
              aria-label={i.key === "cart" && count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : undefined}
              data-testid={`bottom-${i.key}`}
              {...(i.key === "cart" ? { "data-cart-target": true } : {})}
              className={`group relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] leading-none ${i.active ? "font-bold text-sf-primary" : "text-sf-muted"}`}
            >
              <span className={`relative inline-flex h-8 w-14 items-center justify-center rounded-full transition-[background-color,transform] duration-200 ease-spring group-active:scale-90 motion-reduce:transform-none ${i.active ? "animate-pop bg-[color-mix(in_oklab,var(--sf-accent)_38%,var(--sf-bg))]" : ""}`}>
                <Icon name={i.icon} size="md" />
                {i.key === "cart" && count > 0 && (
                  <span key={count} className="on-primary absolute right-1.5 top-0 inline-flex min-w-4 animate-pop items-center justify-center rounded-full bg-sf-primary px-1 text-[10px] font-bold leading-4 tabular-nums text-sf-on-primary" aria-hidden="true">
                    {count}
                  </span>
                )}
              </span>
              <span>{i.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
