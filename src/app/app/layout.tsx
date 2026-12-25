import { headers } from "next/headers";
import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { listStores } from "@/server/modules/stores";
import { signOutAction } from "@/server/actions/auth";
import { emailDeliveryState } from "@/server/email/provider";
import { Logo } from "@/components/ui";
import { Icon } from "@/components/icons";
import { MobileNav, NavLinks } from "./nav";
import { StoreSwitcher } from "./store-switcher";
import { VerifyBanner } from "./verify-banner";
import { AssistantLauncher } from "@/components/assistant/launcher";

const platformLabel = { native: "DigiTechzo", custom: "Custom", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, ctx } = await requireContext();
  // The storefront preview renders full-bleed (header set by src/proxy.ts; clients cannot set it).
  if ((await headers()).get("x-sf-chrome") === "none") return <>{children}</>;
  const stores = await listStores(await getDb(), ctx);
  const active = stores.find((s) => s.id === session.activeStoreId) ?? null;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-4 py-4">
        <Link href="/app" className="inline-flex min-h-9 items-center text-white" aria-label="DigiTechzo Commerce overview">
          <Logo className="text-white [&_span_span]:text-graphite-300" />
        </Link>
      </div>
      <NavLinks showUsage={can(ctx.role, "usage.read")} showTeam={can(ctx.role, "team.read")} />
      <div className="mt-auto border-t border-white/10 p-3 text-xs text-graphite-300">
        <div className="truncate px-2 font-medium text-white">{session.user.name}</div>
        <div className="truncate px-2">{session.user.email}</div>
        <form action={signOutAction} className="mt-2">
          <button
            type="submit"
            className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-2 text-sm text-graphite-300 hover:bg-white/10 hover:text-white lg:min-h-9"
          >
            <Icon name="signOut" />
            Sign out
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="on-dark hidden bg-navy-900 lg:block" aria-label="Primary">
        <div className="sticky top-0 h-dvh">{sidebar}</div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-graphite-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <MobileNav>{sidebar}</MobileNav>
          <div className="min-w-0 text-sm">
            <span className="hidden text-graphite-500 sm:inline">Workspace </span>
            <span className="inline-block max-w-[34vw] truncate align-bottom font-medium text-graphite-900 sm:max-w-none" data-testid="workspace-name">
              {ctx.tenantName}
            </span>
          </div>
          <div className="ml-auto">
            {stores.length > 0 && (
              <StoreSwitcher
                activeId={active?.id ?? null}
                stores={stores.map((s) => ({ id: s.id, name: s.name, platformLabel: platformLabel[s.platform] }))}
              />
            )}
          </div>
        </header>
        {!session.user.emailVerified && <VerifyBanner email={session.user.email} delivery={emailDeliveryState()} />}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-5 sm:px-6 sm:pt-6">{children}</main>
      </div>
      <AssistantLauncher />
    </div>
  );
}
