import { notFound, redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { listCategories } from "@/server/modules/catalogue";
import { isDomainError } from "@/server/modules/errors";
import { getMediaMany } from "@/server/modules/media";
import { getCopyAvailability } from "@/server/modules/product-copy";
import { createStudioDraft, getStudioDraft } from "@/server/modules/product-studio";
import { getStudioJob, getStudioOptions } from "@/server/modules/studio";
import { PageHeader } from "@/components/ui";
import { StudioFlow } from "./studio-flow";

export const metadata = { title: "Product Studio" };

export default async function ProductStudioPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ draft?: string }> }) {
  const { storeId } = await params;
  const { draft: draftId } = await searchParams;
  const { ctx } = await requireContext();
  const db = await getDb();
  const notFoundOn = (e: unknown): never => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  };
  const store = await getStore(db, ctx, storeId).catch(notFoundOn);
  const base = `/app/stores/${store.id}/products`;
  if (store.mode !== "native" || !can(ctx.role, "catalogue.write")) redirect(base);
  // The studio needs photo and drafting rights; other writers use the classic form.
  if (!can(ctx.role, "media.manage") || !can(ctx.role, "creative.use")) redirect(`${base}/new`);
  if (!draftId) {
    const created = await createStudioDraft(db, ctx, store.id).catch((e) => {
      if (isDomainError(e) && e.code === "limit_reached") redirect(`${base}?drafts=full`);
      throw e;
    });
    redirect(`${base}/studio?draft=${created.id}`);
  }
  const draft = await getStudioDraft(db, ctx, store.id, draftId).catch(notFoundOn);
  if (draft.status === "completed" && draft.productId) redirect(`${base}/${draft.productId}`);
  if (draft.status !== "open") redirect(base);

  const [options, copy, categories, source, job, aiJob] = await Promise.all([
    getStudioOptions(db, ctx, store.id),
    getCopyAvailability(db, ctx, store.id),
    listCategories(db, ctx, store.id),
    draft.data.sourceAssetId ? getMediaMany(db, ctx, store.id, [draft.data.sourceAssetId]).then((m) => m[0] ?? null) : null,
    draft.data.jobId ? getStudioJob(db, ctx, store.id, draft.data.jobId).catch(() => null) : null,
    draft.data.aiJobId ? getStudioJob(db, ctx, store.id, draft.data.aiJobId).catch(() => null) : null,
  ]);

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Products", href: base }, { label: "Product Studio" }]}
        title="Add a product"
        description="Start with one photo. Pick the images you like, check the draft text, set the price, then save."
      />
      <StudioFlow
        storeId={store.id}
        draftId={draft.id}
        currency={store.currency ?? ""}
        initial={draft.data}
        initialSource={source}
        initialJob={job}
        initialAiJob={aiJob}
        options={options}
        copy={copy}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        classicHref={`${base}/new`}
        productsHref={base}
      />
    </>
  );
}
