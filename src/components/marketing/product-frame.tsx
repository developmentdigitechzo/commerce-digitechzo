import type { ReactNode } from "react";

/**
 * A framed, CSS-built illustration of a product screen. No images are loaded.
 * The inner mock is exposed to assistive technology as one labelled image, and the visible caption says
 * honestly what it is (an illustration with sample data, or a design preview of something in development).
 */
export function ProductFrame({ title, label, caption, children }: { title: string; label: string; caption: string; children: ReactNode }) {
  return (
    <figure className="min-w-0">
      <div role="img" aria-label={label} className="overflow-hidden rounded-xl border border-graphite-200 bg-white shadow-xl shadow-navy-900/10">
        <div aria-hidden="true" className="flex items-center gap-2 border-b border-graphite-200 bg-graphite-50 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-graphite-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-graphite-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-graphite-300" />
          <span className="ml-2 truncate text-xs font-medium text-graphite-700">{title}</span>
        </div>
        <div aria-hidden="true" className="bg-graphite-50 p-4 sm:p-5">
          {children}
        </div>
      </div>
      <figcaption className="mt-3 text-xs text-graphite-500">{caption}</figcaption>
    </figure>
  );
}
