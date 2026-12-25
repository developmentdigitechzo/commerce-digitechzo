import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { EmptyPlot, Street, StreetShop, streetHue } from "@/components/living/shop";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Stores" };

export default async function StoresPage() {
  const { ctx } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  return (
    <>
      <PageHeader
        title="Stores"
        breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Stores" }]}
        description={stores.length > 0 ? "Tap a shop to walk in." : undefined}
        actions={
          <ButtonLink href="/app/onboarding">
            <Icon name="add" size="sm" />
            Add store
          </ButtonLink>
        }
      />
      {stores.length === 0 ? (
        <EmptyState
          icon="stores"
          title="No stores yet"
          body="Create a store or connect the one you run."
          action={<ButtonLink href="/app/onboarding">Add store</ButtonLink>}
        />
      ) : (
        <Street>
          {stores.map((s, i) => (
            <StreetShop key={s.id} store={s} hue={streetHue(i)}>
              <span className="text-[0.8125rem]">Created {formatDateTime(s.createdAt, s.timezone)}</span>
            </StreetShop>
          ))}
          <EmptyPlot href="/app/onboarding" label="Empty plot next door" hint="Open a new shop or connect a website" />
        </Street>
      )}
    </>
  );
}
