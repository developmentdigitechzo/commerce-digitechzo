import type { ReactNode } from "react";

/**
 * A framed, CSS-built illustration of a product screen. No images are loaded.
 * The inner mock is exposed to assistive technology as one labelled image, and the visible caption says
 * honestly what it is (an illustration with sample data, or a design preview of something in development).
 */
export function ProductFrame({ title, label, caption, children }: { title: string; label: string; caption: string; children: ReactNode }) {
  return (
    <figure className="min-w-0">
      <div role="img" aria-label={label} className="overflow-hidden rounded-[1.5rem] bg-white shadow-e4 ring-1 ring-navy-900/10">
        <div aria-hidden="true" className="flex items-center gap-2 bg-navy-900 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#ff6a4d]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#ffb52e]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#1fb378]" />
          <span className="ml-2 truncate text-xs font-medium text-white">{title}</span>
        </div>
        <div aria-hidden="true" className="bg-graphite-50 p-4 sm:p-5">
          {children}
        </div>
      </div>
      <figcaption className="mt-3 text-xs text-graphite-700">{caption}</figcaption>
    </figure>
  );
}
