import { requireContext } from "@/server/auth/session";
import { can } from "@/server/tenancy/permissions";
import { platformCatalog } from "@/server/modules/integrations";
import { Alert, Card, PageHeader, SectionTitle, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { getAppUrl } from "@/lib/app-url";
import { ConnectStoreForm } from "./connect-store-form";

export const metadata = { title: "Connect an existing store" };

export default async function ConnectStorePage() {
  const { ctx } = await requireContext();
  const allowed = can(ctx.role, "store.create") && can(ctx.role, "integration.manage");
  return (
    <>
      <PageHeader
        title="Connect a store"
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Add store", href: "/app/onboarding" }, { label: "Connect" }]}
      />

      <SectionTitle className="mb-2">Platform</SectionTitle>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {platformCatalog.map((p) => (
          <div
            key={p.key}
            title={p.description}
            className={cx(
              "flex min-h-14 items-center justify-between gap-2 rounded-[var(--radius-card)] border px-4 py-3",
              p.available ? "border-2 border-navy-900 bg-white" : "border-graphite-200 bg-graphite-100",
            )}
            aria-disabled={!p.available || undefined}
          >
            <span className="flex min-w-0 items-center gap-2 font-medium text-navy-900">
              <Icon name="integrations" size="sm" className="text-graphite-500" />
              <span className="truncate">{p.name}</span>
            </span>
            <span
              className={cx(
                "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                p.available ? "bg-accent-50 text-accent-700" : "bg-white text-graphite-500",
              )}
            >
              {p.available ? "Selected" : "Not available yet"}
            </span>
          </div>
        ))}
      </div>

      <SectionTitle className="mb-2">Store details</SectionTitle>
      <Card className="max-w-2xl p-5">
        {allowed ? <ConnectStoreForm baseUrl={getAppUrl()} /> : <Alert tone="warning">Your role cannot connect stores. Ask the workspace owner.</Alert>}
      </Card>
    </>
  );
}
