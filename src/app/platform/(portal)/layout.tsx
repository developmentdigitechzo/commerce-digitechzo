import Link from "@/components/link";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { platformSignOutAction } from "@/server/actions/platform";
import { LogoMark } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlatformNav } from "./nav";

/** Operator console: same tokens as the merchant app, denser and darker chrome so staff always know where they are. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-white px-4 py-2 text-sm font-medium text-navy-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>
      <header className="on-dark sticky top-0 z-20 bg-navy-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2.5 gap-y-0 sm:gap-x-5 px-4 sm:px-6 md:min-h-16">
          <Link href="/platform" className="inline-flex min-h-14 items-center gap-2.5" aria-label="Platform overview">
            <LogoMark className="h-6 w-6" />
            <span className="text-[0.9375rem] font-semibold tracking-[-0.01em]">
              DigiTechzo <span className="font-normal text-graphite-300">Platform</span>
            </span>
          </Link>
          <span className="rounded-full border border-accent-500/40 bg-accent-500/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-accent-100">
            Staff
          </span>
          <PlatformNav />
          <div className="ml-auto flex items-center gap-1">
            <span className="hidden max-w-[16rem] truncate text-xs text-graphite-300 sm:inline" data-testid="platform-admin-email">
              {admin.email}
            </span>
            <form action={platformSignOutAction}>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm text-graphite-300 sm:px-3 transition-colors duration-150 hover:bg-white/10 hover:text-white"
              >
                <Icon name="signOut" className="hidden min-[24rem]:block" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 outline-none sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
