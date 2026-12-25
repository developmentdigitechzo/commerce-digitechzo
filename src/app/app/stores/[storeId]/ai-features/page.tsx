import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getStore } from "@/server/modules/stores";
import { isDomainError } from "@/server/modules/errors";
import { getAiFeaturesOverview } from "@/server/modules/ai-features";
import { Alert, Card, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { addOnStateMeta } from "@/lib/studio-status";
import { FeatureToggle } from "./feature-toggle";

export const metadata = { title: "AI features" };

export default async function AiFeaturesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const notFoundOn = (e: unknown): never => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  };
  const store = await getStore(db, ctx, storeId).catch(notFoundOn);
  const o = await getAiFeaturesOverview(db, ctx, store.id);
  const noKey = !o.configured.text && !o.configured.image;

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "AI features" }]}
        title="AI features"
        description={`Switched on automatically for this store type: ${o.industryName}. Each one shows its real state.`}
      />
      <div className="flex flex-col gap-6">
        {noKey && (
          <Alert tone="info" title="No AI key is connected yet">
            Features marked “Available” work today without one. Features marked “Needs AI key” are built and stay off until an AI key is added for your organization. Nothing is sent to any AI provider now.
          </Alert>
        )}
        <ul className="grid gap-4 md:grid-cols-2" data-testid="ai-features">
          {o.features.map((f) => (
            <li key={f.def.key} data-testid={`ai-feature-${f.def.key}`}>
              <Card className="flex h-full flex-col gap-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold text-navy-900">{f.def.name}</h2>
                  <StatusBadge meta={addOnStateMeta[f.state]} />
                </div>
                <p className="text-sm text-graphite-700">{f.def.description}</p>
                {f.def.worksWithoutKey && f.def.withoutKeyNote && <p className="text-xs text-graphite-500">{f.def.withoutKeyNote}</p>}
                <p className="text-xs text-graphite-500">For {f.def.audience === "shopper" ? "shoppers on your storefront" : "you and your team"}.</p>
                {f.def.merchantToggle && (
                  <FeatureToggle storeId={store.id} featureKey={f.def.key} enabled={f.enabled} dailyCap={f.dailyCap} live={f.live} usable={f.state === "available"} canManage={o.canManage} />
                )}
              </Card>
            </li>
          ))}
        </ul>

        {o.otherIndustries.length > 0 && (
          <section aria-labelledby="other-industries">
            <h2 id="other-industries" className="mb-3 text-sm font-semibold text-navy-900">Other industries</h2>
            <ul className="grid gap-4 md:grid-cols-2" data-testid="ai-features-other">
              {o.otherIndustries.map((x) => (
                <li key={x.def.key}>
                  <Card className="flex h-full flex-col gap-2 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-navy-900">{x.def.name}</h3>
                      {x.def.status === "planned" ? (
                        <StatusBadge meta={addOnStateMeta.planned} />
                      ) : (
                        <span className="rounded-md border border-graphite-200 bg-graphite-100 px-2 py-0.5 text-xs font-medium text-graphite-700">Not for this store type</span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-graphite-500">{x.industryName}</p>
                    <p className="text-sm text-graphite-700">{x.def.description}</p>
                    {x.def.status !== "planned" && <p className="text-xs text-graphite-500">Built. It appears here automatically when this store uses the {x.industryName} template.</p>}
                    {x.def.requiresComplianceReview && <p className="text-xs text-warning-700">Not built. Health guidance is regulated, so it needs a compliance review before any work starts.</p>}
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
