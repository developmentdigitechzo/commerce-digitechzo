import { cookies, headers } from "next/headers";
import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { listStores } from "@/server/modules/stores";
import { signOutAction } from "@/server/actions/auth";
import { emailDeliveryState } from "@/server/email/provider";
import { Logo, LogoMark, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ASSISTANT_HREF, BottomNav, MobileNav, NavLinks, SidebarToggle, TopBarTitle, type NavStore } from "./nav";
import { StoreSwitcher } from "./store-switcher";
import { VerifyBanner } from "./verify-banner";
import { AssistantLauncher } from "@/components/assistant/launcher";

const platformLabel = { native: "DigiTechzo", custom: "Custom", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, ctx } = await requireContext();
  // The storefront preview renders full-bleed (header set by src/proxy.ts; clients cannot set it).
  if ((await headers()).get("x-sf-chrome") === "none") return <>{children}</>;
  const stores = await listStores(await getDb(), ctx);
  const active = stores.find((s) => s.id === session.activeStoreId) ?? null;
  // UI-only preference (desktop rail collapsed); never used for identity or authorization.
  const collapsed = (await cookies()).get("dtz_sidebar")?.value === "collapsed";
  const navStores: NavStore[] = stores.map((s) => ({ id: s.id, name: s.name, mode: s.mode, platform: s.platform }));
  const showUsage = can(ctx.role, "usage.read");
  const showTeam = can(ctx.role, "team.read");
  const showActivity = can(ctx.role, "audit.read");
  const showReports = can(ctx.role, "reports.read");

  const sidebar = (rail: boolean) => (
    <div className="flex h-full flex-col">
      <div className={cx("flex h-16 shrink-0 items-center gap-2 px-5", rail && "lg:justify-center lg:px-0")}>
        <Link href="/app" className="inline-flex min-h-11 items-center rounded-lg text-navy-900" aria-label="DigiTechzo Commerce overview">
          {rail ? <LogoMark /> : <Logo />}
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <NavLinks stores={navStores} activeStoreId={active?.id ?? null} collapsed={rail} showUsage={showUsage} showTeam={showTeam} showActivity={showActivity} showReports={showReports} />
      </div>
      <div className="border-t border-graphite-200 p-3">
        <div className={cx("flex items-center gap-3 rounded-lg px-2 py-2", rail && "lg:justify-center lg:px-0")}>
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-navy-700 to-navy-900 text-xs font-semibold text-white"
            title={rail ? `${session.user.name} (${session.user.email})` : undefined}
          >
            {initials(session.user.name)}
          </span>
          <div className={cx("min-w-0 flex-1", rail && "lg:sr-only")}>
            <div className="truncate text-sm font-medium text-graphite-900">{session.user.name}</div>
            <div className="truncate text-xs text-graphite-500">{session.user.email}</div>
          </div>
        </div>
        <form action={signOutAction} className="mt-1">
          <button
            type="submit"
            title={rail ? "Sign out" : undefined}
            className={cx(
              "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-graphite-600 transition-colors duration-150 hover:bg-graphite-100 hover:text-graphite-900 lg:min-h-9",
              rail && "lg:justify-center lg:px-0",
            )}
          >
            <Icon name="signOut" className="text-graphite-500" />
            <span className={cx(rail && "lg:sr-only")}>Sign out</span>
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className={cx("min-h-dvh lg:grid", collapsed ? "lg:grid-cols-[4.5rem_1fr]" : "lg:grid-cols-[16rem_1fr]")}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>
      <aside className="hidden border-r border-graphite-200 bg-white lg:block" aria-label="Primary">
        <div className="sticky top-0 h-dvh">{sidebar(collapsed)}</div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-graphite-200/80 bg-white/80 px-4 backdrop-blur-xl backdrop-saturate-150 sm:h-16 sm:gap-3 sm:px-6 lg:px-8">
          <MobileNav>{sidebar(false)}</MobileNav>
          <SidebarToggle collapsed={collapsed} />
          <TopBarTitle />
          <div className="hidden min-w-0 items-center gap-2 text-sm sm:flex">
            <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md bg-graphite-100 text-graphite-600 sm:flex">
              <Icon name="organization" size="sm" />
            </span>
            <span className="hidden text-graphite-500 md:inline">Workspace</span>
            <span className="inline-block max-w-[38vw] truncate font-semibold text-graphite-900 sm:max-w-none" data-testid="workspace-name">
              {ctx.tenantName}
            </span>
          </div>
          {/* Search slot: intentionally empty until a real search exists (no dead controls). */}
          <div className="ml-auto flex items-center gap-2">
            <Link
              prefetch={false}
              href={ASSISTANT_HREF}
              className="hidden min-h-10 items-center gap-2 rounded-lg border border-graphite-300 bg-white px-3 text-sm font-medium text-graphite-900 shadow-e1 transition-colors duration-150 hover:border-graphite-400 hover:bg-graphite-50 md:inline-flex"
            >
              <Icon name="ai" size="sm" className="text-accent-700" />
              Ask Assistant
            </Link>
            {stores.length > 0 && (
              <StoreSwitcher
                activeId={active?.id ?? null}
                stores={stores.map((s) => ({ id: s.id, name: s.name, platformLabel: platformLabel[s.platform] }))}
              />
            )}
          </div>
        </header>
        {!session.user.emailVerified && <VerifyBanner email={session.user.email} delivery={emailDeliveryState()} />}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 outline-none sm:px-6 sm:pt-8 md:pb-12 lg:px-10">
          {children}
        </main>
      </div>
      <AssistantLauncher />
      <BottomNav stores={navStores} activeStoreId={active?.id ?? null} showUsage={showUsage} showTeam={showTeam} showActivity={showActivity} showReports={showReports} />
    </div>
  );
}
