import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { PrimaryCtas, container } from "@/components/marketing/sections";
import { notFound as copy } from "@/content/marketing/not-found";

export const metadata: Metadata = { title: copy.title, robots: { index: false, follow: false } };

/** 404 for any unmatched address on the platform host. Store hosts and /app keep their own not-found pages. */
export default function NotFound() {
  return (
    <MarketingShell>
      <section className={`${container} py-20 sm:py-28`}>
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-accent-700">{copy.eyebrow}</p>
          <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-navy-900 sm:text-5xl">{copy.heading}</h1>
          <p className="mt-5 text-lg text-graphite-700">{copy.body}</p>
          <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-1">
            {copy.links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="inline-flex min-h-11 items-center text-base font-medium text-accent-700 hover:underline">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
          <PrimaryCtas className="mt-8" />
        </div>
      </section>
    </MarketingShell>
  );
}
