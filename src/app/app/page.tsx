import Link from "next/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, Card, PageHeader, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StoresTable } from "./stores-table";
import { getTenantOverview } from "@/server/modules/dashboard";
import { RangeTabs } from "@/components/dashboard/range-tabs";
import { OverviewSales } from "@/components/dashboard/overview-sales";
import { parseRange } from "@/lib/dashboard-range";

export const metadata = { title: "Overview" };

export const dynamic = "force-dynamic";

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const range = parseRange((await searchParams).range);
  const { ctx } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  if (stores.length === 0) redirect("/app/onboarding");

  const overview = await getTenantOverview(await getDb(), ctx, { range });
  const attention = stores.filter((s) => s.status === "pending_connection" || s.status === "draft");
  const active = stores.filter((s) => s.status === "active").length;

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <>
            <RangeTabs basePath="/app" current={range} />
            <ButtonLink href="/app/onboarding">
            <Icon name="add" size="sm" />
            Add store
            </ButtonLink>
          </>
        }
      />

      <Card className="mb-5">
        <dl className="grid grid-cols-3 divide-x divide-graphite-200 text-center sm:text-left">
          {[
            ["Stores", stores.length],
            ["Active", active],
            ["Need attention", attention.length],
          ].map(([label, value]) => (
            <div key={label} className="px-4 py-3">
              <dt className="text-xs text-graphite-500">{label}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums text-navy-900">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <OverviewSales o={overview} />

      {attention.length > 0 && (
        <Card className="mb-5">
          <div className="border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="info">Needs attention</SectionTitle>
          </div>
          <ul className="divide-y divide-graphite-200">
            {attention.map((s) => (
              <li key={s.id}>
                <Link href={`/app/stores/${s.id}`} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-graphite-50">
                  <span className="min-w-0">
                    <span className="font-medium text-navy-900">{s.name}</span>
                    <span className="text-graphite-700">{s.status === "draft" ? ": finish setup to publish" : ": waiting for first event"}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-700">
                    Open <Icon name="next" size="sm" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="stores">Stores</SectionTitle>
        </div>
        <StoresTable stores={stores} showCreated={false} />
      </Card>
    </>
  );
}
