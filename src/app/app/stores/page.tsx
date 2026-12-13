import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { storeStatusMeta } from "@/lib/status";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Stores" };

const platform = { native: "DigiTechzo", custom: "Custom website", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

export default async function StoresPage() {
  const { ctx } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  return (
    <>
      <PageHeader
        title="Stores"
        description="Native DigiTechzo stores and connected external stores in this workspace."
        actions={<ButtonLink href="/app/onboarding">Add store</ButtonLink>}
      />
      {stores.length === 0 ? (
        <EmptyState
          title="No stores yet"
          body="Create a new store or connect the store you already run."
          action={<ButtonLink href="/app/onboarding">Add your first store</ButtonLink>}
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-graphite-200 text-xs uppercase tracking-wide text-graphite-500">
              <tr>
                <th scope="col" className="px-5 py-3 font-medium">Store</th>
                <th scope="col" className="px-5 py-3 font-medium">Platform</th>
                <th scope="col" className="px-5 py-3 font-medium">Status</th>
                <th scope="col" className="px-5 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-200">
              {stores.map((s) => (
                <tr key={s.id} className="hover:bg-graphite-50">
                  <td className="px-5 py-3">
                    <Link href={`/app/stores/${s.id}`} className="font-medium text-navy-900 hover:underline">
                      {s.name}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-graphite-700">{platform[s.platform]}</td>
                  <td className="px-5 py-3">
                    <StatusBadge meta={storeStatusMeta[s.status]} />
                  </td>
                  <td className="px-5 py-3 text-graphite-700">{formatDateTime(s.createdAt, s.timezone)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
