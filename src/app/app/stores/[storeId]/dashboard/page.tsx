import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getStoreDashboard } from "@/server/modules/dashboard";
import { isDomainError } from "@/server/modules/errors";
import { PageHeader, Alert } from "@/components/ui";
import { RangeTabs } from "@/components/dashboard/range-tabs";
import { StoreDashboardView } from "@/components/dashboard/store-dashboard";
import { parseRange } from "@/lib/dashboard-range";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function StoreDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { storeId } = await params;
  const range = parseRange((await searchParams).range);
  const { ctx } = await requireContext();
  let dash;
  try {
    dash = await getStoreDashboard(await getDb(), ctx, storeId, { range });
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") notFound();
    if (isDomainError(e) && e.code === "forbidden") return <Alert tone="danger" title="No access">{e.message}</Alert>;
    throw e;
  }
  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: dash.store.name, href: `/app/stores/${dash.store.id}` }, { label: "Dashboard" }]}
        title="Dashboard"
        actions={<RangeTabs basePath={`/app/stores/${dash.store.id}/dashboard`} current={range} />}
      />
      <StoreDashboardView d={dash} />
    </>
  );
}
