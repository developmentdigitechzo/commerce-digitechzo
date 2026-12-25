import { listCoverChoices } from "@/server/modules/media";
import { canonicalOriginForStore } from "@/server/modules/domains";
import { PageHeader } from "@/components/ui";
import { PostEditor } from "../post-editor";
import { blogPageContext } from "../guard";

export const metadata = { title: "New blog post" };

export default async function NewPostPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx, db, store, crumbs, blocked } = await blogPageContext(storeId, "New post", "New post");
  if (blocked) return blocked;
  const [covers, origin] = await Promise.all([listCoverChoices(db, ctx, store.id), canonicalOriginForStore(db, store)]);
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="New post" description="It is saved as a draft. Nothing is visible to shoppers until you publish it." />
      <div className="hue-violet mx-auto max-w-3xl">
        <PostEditor storeId={store.id} postId={null} covers={covers} slugLocked={false} previewHref={null} publicUrlBase={origin ?? ""} initial={{ title: "", slug: "", excerpt: "", body: "", seoTitle: "", seoDescription: "", coverMediaId: "" }} />
      </div>
    </>
  );
}
