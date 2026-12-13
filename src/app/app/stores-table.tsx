import Link from "next/link";
import type { Store } from "@/server/db/schema";
import { StatusBadge } from "@/components/status-badge";
import { Icon } from "@/components/icons";
import { TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { storeStatusMeta } from "@/lib/status";
import { formatDateTime } from "@/lib/format";

const platform = { native: "DigiTechzo", custom: "Custom website", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

function PlatformCell({ s }: { s: Store }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-graphite-700">
      <Icon name={s.platform === "native" ? "stores" : "integrations"} size="sm" className="text-graphite-500" />
      {platform[s.platform]}
    </span>
  );
}

/** Table on md+, compact list on mobile (same data, one link per store in each pattern). */
export function StoresTable({ stores, showCreated = true }: { stores: Store[]; showCreated?: boolean }) {
  return (
    <>
      <ul className="divide-y divide-graphite-200 md:hidden">
        {stores.map((s) => (
          <li key={s.id}>
            <Link href={`/app/stores/${s.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-graphite-50">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-navy-900">{s.name}</span>
                <span className="mt-0.5 block text-xs text-graphite-500">{platform[s.platform]}</span>
              </span>
              <StatusBadge meta={storeStatusMeta[s.status]} />
            </Link>
          </li>
        ))}
      </ul>
      <TableWrap className="hidden md:block">
        <table className={tableClass}>
          <thead className={theadClass}>
            <tr>
              <th scope="col" className={thClass}>Store</th>
              <th scope="col" className={thClass}>Platform</th>
              <th scope="col" className={thClass}>Status</th>
              {showCreated && <th scope="col" className={thClass}>Created</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-graphite-200">
            {stores.map((s) => (
              <tr key={s.id} className="hover:bg-graphite-50">
                <td className={tdClass}>
                  <Link href={`/app/stores/${s.id}`} className="font-medium text-navy-900 hover:underline">
                    {s.name}
                  </Link>
                </td>
                <td className={tdClass}>
                  <PlatformCell s={s} />
                </td>
                <td className={tdClass}>
                  <StatusBadge meta={storeStatusMeta[s.status]} />
                </td>
                {showCreated && <td className={`${tdClass} whitespace-nowrap text-graphite-700`}>{formatDateTime(s.createdAt, s.timezone)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}
