import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { signOutAction } from "@/server/actions/auth";
import { switchStoreAction } from "@/server/actions/stores";
import { Logo } from "@/components/ui";
import { MobileNav, NavLinks } from "./nav";

const platformLabel = { native: "DigiTechzo", custom: "Custom", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, ctx } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  const active = stores.find((s) => s.id === session.activeStoreId) ?? null;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-4 py-5">
        <Link href="/app" className="text-white">
          <Logo className="text-white [&_span_span]:text-graphite-300" />
        </Link>
      </div>
      <NavLinks />
      <div className="mt-auto border-t border-white/10 p-4 text-xs text-graphite-300">
        <div className="truncate font-medium text-white">{session.user.name}</div>
        <div className="truncate">{session.user.email}</div>
        <form action={signOutAction} className="mt-3">
          <button type="submit" className="rounded-md px-2 py-1 text-graphite-300 hover:bg-white/10 hover:text-white">
            Sign out
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden bg-navy-900 lg:block" aria-label="Primary">
        <div className="sticky top-0 h-dvh">{sidebar}</div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-graphite-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <MobileNav>{sidebar}</MobileNav>
          <div className="min-w-0 text-sm">
            <span className="text-graphite-500">Workspace</span>{" "}
            <span className="inline-block max-w-[40vw] truncate align-bottom font-medium text-graphite-900 sm:max-w-none" data-testid="workspace-name">
              {ctx.tenantName}
            </span>
          </div>
          <div className="ml-auto">
            {stores.length > 0 && (
              <details className="relative">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg border border-graphite-300 px-3 text-sm hover:bg-graphite-100">
                  <span className="text-graphite-500">Store</span>
                  <span className="max-w-[10rem] truncate font-medium" data-testid="active-store">
                    {active ? active.name : "Select store"}
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5">
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </summary>
                <div className="absolute right-0 mt-2 w-72 rounded-lg border border-graphite-200 bg-white p-1 shadow-lg">
                  {stores.map((s) => (
                    <form key={s.id} action={switchStoreAction}>
                      <input type="hidden" name="storeId" value={s.id} />
                      <button
                        type="submit"
                        className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-graphite-100"
                        aria-current={s.id === active?.id ? "true" : undefined}
                      >
                        <span className="truncate">{s.name}</span>
                        <span className="shrink-0 text-xs text-graphite-500">{platformLabel[s.platform]}</span>
                      </button>
                    </form>
                  ))}
                  <Link href="/app/onboarding" className="block rounded-md px-3 py-2 text-sm text-accent-700 hover:bg-graphite-100">
                    + Add store
                  </Link>
                </div>
              </details>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
