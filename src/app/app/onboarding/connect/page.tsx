import { requireContext } from "@/server/auth/session";
import { can } from "@/server/tenancy/permissions";
import { platformCatalog } from "@/server/modules/integrations";
import { Alert, Card, PageHeader, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Scene } from "@/components/art";
import { BlockTitle } from "@/components/living/pieces";
import { hueClass, type Hue } from "@/lib/page-look";
import { getAppUrl } from "@/lib/app-url";
import Link from "@/components/link";
import { canStoreCredentials } from "@/server/security/secret-box";
import { ConnectStoreForm } from "./connect-store-form";
import { WooConnectForm } from "./woo-connect-form";

export const metadata = { title: "Connect an existing store" };

const platformLook: Record<string, { hue: Hue; icon: IconName }> = {
  custom: { hue: "sky", icon: "developers" },
  woocommerce: { hue: "violet", icon: "stores" },
  shopify: { hue: "green", icon: "orders" },
};

export default async function ConnectStorePage({ searchParams }: { searchParams: Promise<{ platform?: string }> }) {
  const { ctx } = await requireContext();
  const requested = (await searchParams).platform;
  const selected = platformCatalog.find((p) => p.key === requested && p.available)?.key ?? "custom";
  const allowed = can(ctx.role, "store.create") && can(ctx.role, "integration.manage");
  return (
    <>
      <PageHeader
        title="Connect a store"
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Add store", href: "/app/onboarding" }, { label: "Connect" }]}
      />

      <BlockTitle title="What is your website built on?" />
      <div className="stagger mb-8 grid grid-cols-3 gap-2.5 sm:gap-4">
        {platformCatalog.map((p) => {
          const isSelected = p.key === selected;
          const look = platformLook[p.key] ?? { hue: "sky" as const, icon: "globe" as const };
          const body = (
            <>
              <span
                aria-hidden="true"
                className={cx(
                  "flex h-14 w-14 items-center justify-center rounded-[1.25rem] transition-transform duration-300 ease-spring sm:h-16 sm:w-16",
                  p.available ? "bg-white text-hue-ink group-hover:-rotate-6 group-hover:scale-110" : "bg-graphite-150 text-graphite-600",
                )}
              >
                <Icon name={look.icon} size="lg" />
              </span>
              <span className="w-full text-xs font-bold leading-5 tracking-[-0.02em] text-navy-900 min-[380px]:text-[0.8125rem] sm:text-base">{p.name}</span>
              <span
                className={cx(
                  "rounded-full px-2.5 py-1 text-xs font-semibold leading-4",
                  isSelected ? "bg-navy-900 text-white" : p.available ? "bg-white text-hue-ink" : "text-graphite-600",
                )}
              >
                {isSelected ? "Selected" : p.available ? "Choose" : "Not available yet"}
              </span>
            </>
          );
          const cls = cx(
            "group flex min-w-0 flex-col items-center gap-2 rounded-[var(--radius-card)] border-2 px-2 py-4 text-center transition-[transform,border-color] duration-300 ease-spring",
            p.available ? cx(hueClass[look.hue], "bg-hue-soft active:scale-95", isSelected ? "border-navy-900" : "border-transparent hover:-translate-y-1") : "border-dashed border-graphite-300",
          );
          return p.available ? (
            <Link
              key={p.key}
              href={`/app/onboarding/connect?platform=${p.key}`}
              title={p.description}
              className={cls}
              aria-current={isSelected ? "true" : undefined}
              data-testid={`platform-${p.key}`}
            >
              {body}
            </Link>
          ) : (
            <div key={p.key} title={p.description} className={cls} aria-disabled="true" data-testid={`platform-${p.key}`}>
              {body}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <section>
          <BlockTitle title="Store details" />
          <Card className="p-5 sm:p-6">
            {!allowed ? (
              <Alert tone="warning">Your role cannot connect stores. Ask the workspace owner.</Alert>
            ) : selected === "woocommerce" && !canStoreCredentials() ? (
              <Alert tone="warning" title="WooCommerce cannot be connected on this server yet">
                Your WooCommerce keys must be stored encrypted, and this server has no encryption key set up. Nothing is wrong with your store. You can connect it as a custom website meanwhile.
              </Alert>
            ) : selected === "woocommerce" ? (
              <WooConnectForm baseUrl={getAppUrl()} />
            ) : (
              <ConnectStoreForm baseUrl={getAppUrl()} />
            )}
          </Card>
        </section>
        <aside className="hue-violet rounded-[var(--radius-card)] bg-hue-soft p-5 text-center lg:mt-12">
          <Scene name="connect" className="mx-auto w-40" />
          <h2 className="mt-2 text-lg font-bold tracking-[-0.02em] text-navy-900">Your website stays yours</h2>
          <p className="mt-1 text-sm leading-6 text-graphite-700">Nothing moves and nothing on your site is changed.</p>
        </aside>
      </div>
    </>
  );
}
