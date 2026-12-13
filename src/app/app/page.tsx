import Link from "next/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { storeStatusMeta } from "@/lib/status";

export const metadata = { title: "Overview" };

export default async function OverviewPage() {
  const { ctx, session } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  if (stores.length === 0) redirect("/app/onboarding");

  const attention = stores.filter((s) => s.status === "pending_connection" || s.status === "draft");

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title={`Welcome, ${session.user.name.split(" ")[0]}`}
        description="Your stores and what needs your attention."
        actions={<ButtonLink href="/app/onboarding">Add store</ButtonLink>}
      />

      {attention.length > 0 && (
        <Card className="mb-6 p-5">
          <h2 className="text-sm font-semibold text-navy-900">Next steps</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {attention.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {s.status === "draft"
                    ? `Finish setting up “${s.name}” before it can be published.`
                    : `“${s.name}” is waiting for a verified event from the connected store.`}
                </span>
                <Link href={`/app/stores/${s.id}`} className="font-medium text-accent-700 hover:underline">
                  Continue →
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <div className="border-b border-graphite-200 px-5 py-3 text-sm font-semibold text-navy-900">Stores</div>
        <ul className="divide-y divide-graphite-200">
          {stores.map((s) => (
            <li key={s.id}>
              <Link href={`/app/stores/${s.id}`} className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-graphite-50">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-graphite-900">{s.name}</div>
                  <div className="text-xs text-graphite-500">
                    {s.mode === "native" ? "DigiTechzo store" : "Connected · Custom website"}
                  </div>
                </div>
                <StatusBadge meta={storeStatusMeta[s.status]} />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
