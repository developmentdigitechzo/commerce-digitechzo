import { requireContext } from "@/server/auth/session";
import { can } from "@/server/tenancy/permissions";
import { platformCatalog } from "@/server/modules/integrations";
import { Alert, Card, PageHeader, SectionTitle, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { getAppUrl } from "@/lib/app-url";
import Link from "next/link";
import { ConnectStoreForm } from "./connect-store-form";
import { WooConnectForm } from "./woo-connect-form";

export const metadata = { title: "Connect an existing store" };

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

      <SectionTitle className="mb-2">Platform</SectionTitle>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {platformCatalog.map((p) => {
          const isSelected = p.key === selected;
          const body = (
            <>
              <span className="flex min-w-0 items-center gap-2 font-medium text-navy-900">
                <Icon name="integrations" size="sm" className="text-graphite-500" />
                <span className="truncate">{p.name}</span>
              </span>
              <span
                className={cx(
                  "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                  isSelected ? "bg-accent-50 text-accent-700" : p.available ? "bg-graphite-100 text-graphite-700" : "bg-white text-graphite-500",
                )}
              >
                {isSelected ? "Selected" : p.available ? "Choose" : "Not available yet"}
              </span>
            </>
          );
          const cls = cx(
            "flex min-h-14 items-center justify-between gap-2 rounded-[var(--radius-card)] border px-4 py-3",
            isSelected ? "border-2 border-navy-900 bg-white" : p.available ? "border-graphite-300 bg-white hover:border-navy-900" : "border-graphite-200 bg-graphite-100",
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

      <SectionTitle className="mb-2">Store details</SectionTitle>
      <Card className="max-w-2xl p-5">
        {!allowed ? (
          <Alert tone="warning">Your role cannot connect stores. Ask the workspace owner.</Alert>
        ) : selected === "woocommerce" ? (
          <WooConnectForm baseUrl={getAppUrl()} />
        ) : (
          <ConnectStoreForm baseUrl={getAppUrl()} />
        )}
      </Card>
    </>
  );
}
