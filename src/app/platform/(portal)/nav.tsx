"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";

const items = [
  { href: "/platform", label: "Overview", icon: "overview", exact: true },
  { href: "/platform/tenants", label: "Organizations", icon: "stores", exact: false },
] as const;

export function PlatformNav() {
  const path = usePathname();
  return (
    <nav aria-label="Platform" className="order-last -mx-1 flex w-full gap-1 overflow-x-auto pb-2 scrollbar-none md:order-none md:mx-0 md:w-auto md:items-center md:pb-0">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-[background-color,color,scale] duration-200 ease-spring active:scale-95",
              active ? "bg-white text-navy-900" : "text-graphite-300 hover:bg-white/10 hover:text-white",
            )}
          >
            <Icon name={i.icon} size="sm" />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
