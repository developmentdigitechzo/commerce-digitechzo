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
    <nav aria-label="Platform" className="order-last flex w-full gap-1 sm:order-none sm:w-auto">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "inline-flex min-h-11 items-center rounded-md px-3 text-sm md:min-h-9",
              active ? "bg-white/10 font-medium text-white" : "text-graphite-300 hover:bg-white/10 hover:text-white",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
