import Link from "@/components/link";
import { Logo } from "@/components/ui";
import { COMPANY } from "@/content/marketing/company";
import { BRAND, FOOTER, FOOTER_GROUPS } from "@/content/marketing/site";

/** Public site footer. Usage: `<SiteFooter />`. */
export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="on-dark border-t border-white/10 bg-navy-950 text-white">
      <div className="mx-auto max-w-6xl px-5 py-12 sm:py-16">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_3fr]">
          <div>
            <Logo className="text-white [&_span_span]:text-white/75" />
            <p className="mt-5 text-3xl font-bold leading-[1.02] tracking-[-0.035em] text-white">{BRAND.tagline}</p>
            <p className="mt-3 max-w-xs text-sm text-graphite-300">{BRAND.positioning}</p>
            <ul className="mt-4 flex flex-col text-sm">
              <li>
                <a href={`mailto:${COMPANY.email}`} className="inline-flex min-h-11 items-center text-graphite-200 hover:text-white hover:underline lg:min-h-9">
                  {COMPANY.email}
                </a>
              </li>
              {COMPANY.phones.map((p) => (
                <li key={p.tel}>
                  <a href={`tel:${p.tel}`} className="inline-flex min-h-11 items-center text-graphite-200 hover:text-white hover:underline lg:min-h-9">
                    {p.display}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <nav aria-label={FOOTER.navLabel} className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
            {FOOTER_GROUPS.map((g) => (
              <div key={g.title}>
                <h2 className="text-sm font-semibold text-white">{g.title}</h2>
                <ul className="mt-2 flex flex-col">
                  {g.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="inline-flex min-h-11 items-center text-sm text-graphite-200 hover:text-white hover:underline lg:min-h-9">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-white/10 pt-6 text-sm text-graphite-300 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {FOOTER.copyright}
          </p>
          <p>{FOOTER.note}</p>
        </div>
      </div>
    </footer>
  );
}
