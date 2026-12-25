import Link from "next/link";
import { RANGE_OPTIONS, type RangeDays } from "@/lib/dashboard-range";
import { T } from "@/lib/dashboard-copy";
import { cx } from "@/components/ui";

/** Plain links (work without JavaScript). The current range is announced with aria-current. */
export function RangeTabs({ basePath, current }: { basePath: string; current: RangeDays }) {
  return (
    <nav aria-label={T.range}>
      <ul className="inline-flex rounded-full bg-white p-1 shadow-e1">
        {RANGE_OPTIONS.map((n) => (
          <li key={n}>
            <Link
              href={`${basePath}?range=${n}`}
              scroll={false}
              aria-current={n === current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 min-w-14 items-center justify-center rounded-full px-3.5 text-sm font-semibold transition-[background-color,color,transform] duration-200 ease-spring active:scale-90 md:min-h-9",
                n === current ? "animate-pop bg-navy-900 text-white" : "text-graphite-700 hover:bg-graphite-100",
              )}
            >
              {n} days
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
