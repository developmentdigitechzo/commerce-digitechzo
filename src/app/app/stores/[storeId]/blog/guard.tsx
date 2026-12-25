import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";

/** Shared page entry: resolves the store inside the session's tenant, or renders the honest reason the blog is unavailable. */
export async function blogPageContext(storeId: string, title: string, crumbTail?: string) {
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [
    { label: "Stores", href: "/app/stores" },
    { label: store.name, href: `/app/stores/${store.id}` },
    ...(crumbTail ? [{ label: "Blog", href: `/app/stores/${store.id}/blog` }, { label: crumbTail }] : [{ label: "Blog" }]),
  ];
  const back = <ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>;
  let blocked: React.ReactNode = null;
  if (store.mode !== "native") {
    blocked = <EmptyState title="The blog is for stores created here" body="A connected store keeps its blog on its own platform. DigiTechzo does not host or change it." action={back} />;
  } else if (!can(ctx.role, "blog.write")) {
    blocked = <EmptyState title="You do not have access to the blog" body="Ask your workspace owner or an admin to change your role." action={back} />;
  }
  return { ctx, db, store, crumbs, blocked: blocked ? (<><PageHeader breadcrumb={crumbs} title={title} />{blocked}</>) : null };
}
