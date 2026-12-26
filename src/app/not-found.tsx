import type { Metadata } from "next";
import Link from "@/components/link";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Scene } from "@/components/art";
import { Awning } from "@/components/marketing/stage";
import { PrimaryCtas, container } from "@/components/marketing/sections";
import { notFound as copy } from "@/content/marketing/not-found";

export const metadata: Metadata = { title: copy.title, robots: { index: false, follow: false } };

/** 404 for any unmatched address on the platform host. Store hosts and /app keep their own not-found pages. */
export default function NotFound() {
  return (
    <MarketingShell>
      <div className="hue-sky bg-hue-soft">
      <Awning />
      <section className={`${container} grid items-center gap-8 py-14 sm:py-20 lg:grid-cols-[1.2fr_1fr]`}>
        <div className="max-w-2xl">
          <p className="text-sm font-bold text-hue-ink">{copy.eyebrow}</p>
          <h1 className="mt-3 text-balance text-[clamp(2.75rem,1.6rem+4.6vw,5rem)] font-bold leading-[0.98] tracking-[-0.045em] text-navy-900">{copy.heading}</h1>
          <p className="mt-5 text-lg text-graphite-700">{copy.body}</p>
          <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-1">
            {copy.links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="inline-flex min-h-11 items-center text-base font-bold text-hue-ink hover:underline">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
          <PrimaryCtas className="mt-8" />
        </div>
        <Scene name="delivery" className="order-first mx-auto h-44 animate-pop sm:h-72 lg:order-none lg:h-[22rem]" />
      </section>
      </div>
    </MarketingShell>
  );
}
