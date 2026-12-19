import Link from "next/link";
import { RANGE_OPTIONS, type RangeDays } from "@/lib/dashboard-range";
import { T } from "@/lib/dashboard-copy";
import { cx } from "@/components/ui";

/** Plain links (work without JavaScript). The current range is announced with aria-current. */
export function RangeTabs({ basePath, current }: { basePath: string; current: RangeDays }) {
  return (
    <nav aria-label={T.range}>
      <ul className="inline-flex rounded-md border border-graphite-300 bg-white p-0.5">
        {RANGE_OPTIONS.map((n) => (
          <li key={n}>
            <Link
              href={`${basePath}?range=${n}`}
              aria-current={n === current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 min-w-14 items-center justify-center rounded px-3 text-sm md:min-h-9",
                n === current ? "bg-navy-900 font-medium text-white" : "text-graphite-700 hover:bg-graphite-100",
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
