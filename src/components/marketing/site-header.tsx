import Link from "@/components/link";
import { Logo } from "@/components/ui";
import { HEADER_ACTIONS, HEADER_NAV } from "@/content/marketing/site";
import { MobileMenu } from "./mobile-menu";

const navLink =
  "inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-2.5 text-sm font-medium text-graphite-700 transition-[background-color,color,transform] duration-200 ease-spring hover:bg-accent-50 hover:text-navy-900 active:scale-95 xl:px-3";

/** Skip link; its target is `#main`. MarketingShell renders both. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-navy-900 focus:px-4 focus:text-sm focus:font-medium focus:text-white"
    >
      {HEADER_ACTIONS.skipLabel}
    </a>
  );
}

/** Public site header: desktop navigation from `lg`, a disclosure menu that needs no JavaScript below it. Usage: `<SiteHeader />`. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-xl backdrop-saturate-150">
      <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5">
        <Link href="/" aria-label={HEADER_ACTIONS.homeLabel} className="inline-flex min-h-11 items-center rounded-md">
          <Logo className="text-navy-900" />
        </Link>

        <nav aria-label={HEADER_ACTIONS.navLabel} className="hidden lg:block">
          <ul className="flex items-center">
            {HEADER_NAV.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={navLink}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden items-center gap-1 lg:flex">
          <Link href={HEADER_ACTIONS.signIn.href} className={navLink}>
            {HEADER_ACTIONS.signIn.label}
          </Link>
          <Link
            href={HEADER_ACTIONS.start.href}
            className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full bg-navy-900 px-5 text-sm font-semibold text-white transition-[background-color,transform] duration-200 ease-spring hover:bg-navy-800 active:scale-95"
          >
            {HEADER_ACTIONS.start.label}
          </Link>
        </div>

        <MobileMenu />
      </div>
    </header>
  );
}
