import Link from "@/components/link";
import { RANGE_OPTIONS } from "@/lib/dashboard-range";
import { T } from "@/lib/dashboard-copy";
import { cx } from "@/components/ui";

/** Plain links (work without JavaScript). The current range is announced with aria-current. */
export function RangeTabs({ basePath, current, options = RANGE_OPTIONS, query = "" }: { basePath: string; current: number | null; options?: readonly number[]; query?: string }) {
  return (
    <nav aria-label={T.range}>
      <ul className="inline-flex rounded-full bg-white p-1 shadow-e1">
        {options.map((n) => (
          <li key={n}>
            <Link
              href={`${basePath}?${query}range=${n}`}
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
