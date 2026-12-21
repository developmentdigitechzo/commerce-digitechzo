import Link from "next/link";
import { ButtonLink, Logo, cx } from "./ui";

/** Public site chrome (home, pricing). Translucent sticky header, honest footer. No claims, logos or metrics. */
export function MarketingHeader({ current }: { current?: "home" | "pricing" }) {
  const link = (href: string, label: string, active?: boolean) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors duration-150 md:min-h-9",
        active ? "text-navy-900" : "text-graphite-600 hover:text-navy-900",
      )}
    >
      {label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 border-b border-graphite-200/70 bg-white/75 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5 sm:px-6">
        <Link href="/" aria-label="DigiTechzo Commerce home" className="inline-flex min-h-11 items-center rounded-lg text-navy-900">
          <Logo className="max-[480px]:[&_span_span]:hidden" />
        </Link>
        <nav aria-label="Site" className="flex items-center gap-0.5 sm:gap-1">
          <span className="hidden md:contents">
            {link("/#capabilities", "Platform")}
            {link("/#how-it-works", "How it works")}
          </span>
          <span className="hidden sm:contents">{link("/pricing", "Pricing", current === "pricing")}</span>
          {link("/login", "Sign in")}
          <ButtonLink href="/signup" size="sm" className="ml-1 md:min-h-9 md:px-4">
            Get started
          </ButtonLink>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  const col = (title: string, links: [string, string][]) => (
    <div>
      <h2 className="text-[0.8125rem] font-semibold text-graphite-900">{title}</h2>
      <ul className="mt-3 space-y-1">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="inline-flex min-h-11 items-center text-sm text-graphite-600 transition-colors duration-150 hover:text-navy-900 md:min-h-8">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <footer className="border-t border-graphite-200 bg-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo className="text-navy-900" />
          <p className="mt-3 text-sm font-medium text-graphite-900">Commerce, Connected.</p>
          <p className="mt-2 max-w-xs text-sm leading-6 text-graphite-500">
            Early access. Capabilities are listed only when they are implemented and tested.
          </p>
        </div>
        {col("Product", [
          ["/#capabilities", "Platform"],
          ["/#how-it-works", "How it works"],
          ["/pricing", "Pricing"],
        ])}
        {col("Account", [
          ["/signup", "Create account"],
          ["/login", "Sign in"],
        ])}
      </div>
      <div className="border-t border-graphite-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-5 text-xs text-graphite-500 sm:px-6">
          <span>© {new Date().getFullYear()} DigiTechzo Commerce</span>
        </div>
      </div>
    </footer>
  );
}
