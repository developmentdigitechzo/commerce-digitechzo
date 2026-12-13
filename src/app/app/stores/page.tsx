import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StoresTable } from "../stores-table";

export const metadata = { title: "Stores" };

export default async function StoresPage() {
  const { ctx } = await requireContext();
  const stores = await listStores(await getDb(), ctx);
  return (
    <>
      <PageHeader
        title="Stores"
        breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Stores" }]}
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
        <Card>
          <StoresTable stores={stores} />
        </Card>
      )}
    </>
  );
}
