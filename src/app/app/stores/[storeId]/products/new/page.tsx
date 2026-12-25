import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listCategories } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, PageHeader } from "@/components/ui";
import { ProductForm } from "../product-form";

export const metadata = { title: "New product" };

export default async function NewProductPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  if (store.mode !== "native" || !can(ctx.role, "catalogue.write")) redirect(`/app/stores/${store.id}/products`);
  const categories = await listCategories(db, ctx, store.id);
  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Products", href: `/app/stores/${store.id}/products` }, { label: "New" }]}
        title="New product"
        description="Create the product first, then add variants and opening stock."
        actions={can(ctx.role, "media.manage") && can(ctx.role, "creative.use") ? <ButtonLink href={`/app/stores/${store.id}/products/studio`} variant="secondary">Start with a photo instead</ButtonLink> : undefined}
      />
      <div className="hue-marigold rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 shadow-e1 sm:p-6">
        <ProductForm
          storeId={store.id}
          currency={store.currency ?? ""}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          preview
          defaults={{ name: "", slug: "", description: "", status: "draft", price: "", categoryId: "" }}
        />
      </div>
    </>
  );
}
