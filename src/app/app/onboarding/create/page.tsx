import { requireContext } from "@/server/auth/session";
import { can } from "@/server/tenancy/permissions";
import { Alert, Card, PageHeader } from "@/components/ui";
import { CreateStoreForm } from "./create-store-form";
import { countryOptions, timezoneOptions } from "@/lib/locale-options";

export const metadata = { title: "Create a new store" };

export default async function CreateStorePage() {
  const { ctx } = await requireContext();
  return (
    <>
      <PageHeader
        title="Create a store"
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Add store", href: "/app/onboarding" }, { label: "Create" }]}
      />
      <Card className="max-w-2xl p-5">
        {can(ctx.role, "store.create") ? (
          <CreateStoreForm countries={countryOptions} timezones={timezoneOptions} />
        ) : (
          <Alert tone="warning">Your role cannot create stores. Ask the workspace owner.</Alert>
        )}
      </Card>
    </>
  );
}
