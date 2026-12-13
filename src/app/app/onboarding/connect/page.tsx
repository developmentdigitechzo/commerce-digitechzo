import { requireContext } from "@/server/auth/session";
import { can } from "@/server/tenancy/permissions";
import { platformCatalog } from "@/server/modules/integrations";
import { Alert, Card, PageHeader } from "@/components/ui";
import { ConnectStoreForm } from "./connect-store-form";

export const metadata = { title: "Connect an existing store" };

export default async function ConnectStorePage() {
  const { ctx } = await requireContext();
  const allowed = can(ctx.role, "store.create") && can(ctx.role, "integration.manage");
  return (
    <>
      <PageHeader
        eyebrow="Connect Existing Store"
        title="Connect your store"
        description="Your website stays the source of truth for checkout and orders. DigiTechzo receives events you send and never changes your store."
      />

      <h2 className="mb-3 text-sm font-semibold text-navy-900">1. Choose your platform</h2>
      <div className="mb-8 grid gap-3 md:grid-cols-3">
        {platformCatalog.map((p) => (
          <div
            key={p.key}
            className={
              p.available
                ? "rounded-[var(--radius-card)] border-2 border-navy-900 bg-white p-5"
                : "rounded-[var(--radius-card)] border border-graphite-200 bg-graphite-100 p-5"
            }
            aria-disabled={!p.available || undefined}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-navy-900">{p.name}</h3>
              <span
                className={
                  p.available
                    ? "rounded-full bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700"
                    : "rounded-full bg-white px-2 py-0.5 text-xs font-medium text-graphite-500"
                }
              >
                {p.available ? "Selected" : "Not available yet"}
              </span>
            </div>
            <p className="mt-2 text-sm text-graphite-700">{p.description}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-3 text-sm font-semibold text-navy-900">2. Store details</h2>
      <Card className="max-w-2xl p-6">
        {allowed ? (
          <ConnectStoreForm />
        ) : (
          <Alert tone="warning">Your role cannot connect stores. Ask the workspace owner.</Alert>
        )}
      </Card>
    </>
  );
}
