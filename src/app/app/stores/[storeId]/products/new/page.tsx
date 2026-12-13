import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listCategories } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { Card, PageHeader } from "@/components/ui";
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
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-graphite-500">
        <Link href="/app/stores" className="hover:underline">Stores</Link> /{" "}
        <Link href={`/app/stores/${store.id}`} className="hover:underline">{store.name}</Link> /{" "}
        <Link href={`/app/stores/${store.id}/products`} className="hover:underline">Products</Link> /{" "}
        <span className="text-graphite-700">New</span>
      </nav>
      <PageHeader title="New product" description="Create the product first, then add variants and opening stock." />
      <Card className="max-w-2xl p-5">
        <ProductForm
          storeId={store.id}
          currency={store.currency ?? ""}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          defaults={{ name: "", slug: "", description: "", status: "draft", price: "", categoryId: "" }}
        />
      </Card>
    </>
  );
}
