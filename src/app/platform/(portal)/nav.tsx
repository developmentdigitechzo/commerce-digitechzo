"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const items = [
  { href: "/platform", label: "Overview", exact: true },
  { href: "/platform/tenants", label: "Organizations", exact: false },
];

export function PlatformNav() {
  const path = usePathname();
  return (
    <nav aria-label="Platform" className="order-last -mx-1 flex w-full gap-1 overflow-x-auto pb-2 scrollbar-none md:order-none md:mx-0 md:w-auto md:self-stretch md:pb-0">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "relative inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors duration-150 md:min-h-14 md:rounded-none md:px-2",
              "md:after:absolute md:after:inset-x-2 md:after:bottom-0 md:after:h-0.5 md:after:rounded-full",
              active ? "bg-white/10 text-white md:bg-transparent md:after:bg-accent-500" : "text-graphite-300 hover:text-white",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
