import Link from "next/link";
import { requirePlatformAdmin } from "@/server/auth/platform-session";
import { platformSignOutAction } from "@/server/actions/platform";
import { Logo } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PlatformNav } from "./nav";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-graphite-50">
      <header className="on-dark bg-navy-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
          <Link href="/platform" className="inline-flex min-h-11 items-center" aria-label="Platform overview">
            <Logo className="text-white [&_span_span]:text-graphite-300" />
          </Link>
          <span className="rounded border border-white/20 px-1.5 py-0.5 text-xs text-graphite-300">Staff</span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[16rem] truncate text-xs text-graphite-300 sm:inline" data-testid="platform-admin-email">
              {admin.email}
            </span>
            <form action={platformSignOutAction}>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-graphite-300 hover:bg-white/10 hover:text-white md:min-h-9"
              >
                <Icon name="signOut" />
                Sign out
              </button>
            </form>
          </div>
          <PlatformNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-6">{children}</main>
    </div>
  );
}
