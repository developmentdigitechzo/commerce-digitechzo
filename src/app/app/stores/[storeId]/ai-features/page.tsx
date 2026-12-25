import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getStore } from "@/server/modules/stores";
import { isDomainError } from "@/server/modules/errors";
import { getAiFeaturesOverview } from "@/server/modules/ai-features";
import { Alert, PageHeader, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { hueFor } from "@/components/commerce/look";
import { StatusBadge } from "@/components/status-badge";
import { addOnStateMeta } from "@/lib/studio-status";
import { FeatureToggle } from "./feature-toggle";

/** Decorative picture per feature family, matched on the key; anything new gets the spark. */
const iconFor = (key: string): IconName =>
  /size|guide/.test(key) ? "checklist" : /try|fit|look/.test(key) ? "account" : /copy|describ|text|tag/.test(key) ? "page" : /photo|image|scene|studio|room/.test(key) ? "preview" : /find|search|quiz/.test(key) ? "search" : "ai";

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
      <div className="hue-sky flex flex-col gap-6">
        {noKey && (
          <Alert tone="info" title="No AI key is connected yet">
            Features marked “Available” work today without one. Features marked “Needs AI key” are built and stay off until an AI key is added for your organization. Nothing is sent to any AI provider now.
          </Alert>
        )}
        <ul className="stagger grid gap-4 md:grid-cols-2" data-testid="ai-features">
          {o.features.map((f) => (
            <li key={f.def.key} data-testid={`ai-feature-${f.def.key}`} className={cx(hueFor(f.def.key), "min-w-0")}>
              <article className="group/ai flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white shadow-e1 transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1 hover:shadow-e3">
                <div className="relative flex h-24 items-end justify-between overflow-hidden bg-hue-soft px-5 pb-3">
                  <span aria-hidden="true" className="absolute -right-5 -top-8 h-28 w-28 rounded-full bg-hue opacity-30 transition-transform duration-500 ease-spring group-hover/ai:scale-125" />
                  <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-hue-ink shadow-e2 transition-transform duration-300 ease-spring group-hover/ai:-rotate-6"><Icon name={iconFor(f.def.key)} size="lg" /></span>
                  <span className="relative"><StatusBadge meta={addOnStateMeta[f.state]} /></span>
                </div>
                <div className="flex flex-1 flex-col gap-2.5 p-5">
                  <h2 className="text-lg font-bold leading-6 tracking-tight text-navy-900">{f.def.name}</h2>
                  <p className="text-sm text-graphite-900">{f.def.description}</p>
                  {f.def.worksWithoutKey && f.def.withoutKeyNote && <p className="text-xs text-graphite-700">{f.def.withoutKeyNote}</p>}
                  <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-graphite-100 px-2.5 py-1 text-xs font-medium text-graphite-700">
                    <Icon name={f.def.audience === "shopper" ? "cart" : "team"} size="sm" />
                    For {f.def.audience === "shopper" ? "shoppers on your storefront" : "you and your team"}
                  </p>
                  {f.def.merchantToggle && (
                    <FeatureToggle storeId={store.id} featureKey={f.def.key} enabled={f.enabled} dailyCap={f.dailyCap} live={f.live} usable={f.state === "available"} canManage={o.canManage} />
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>

        {o.otherIndustries.length > 0 && (
          <section aria-labelledby="other-industries" className="reveal">
            <h2 id="other-industries" className="mb-3 text-lg font-bold text-navy-900">Other industries</h2>
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 scrollbar-none md:mx-0 md:grid md:grid-cols-3 md:px-0" data-testid="ai-features-other">
              {o.otherIndustries.map((x) => (
                <li key={x.def.key} className={cx(hueFor(x.def.key), "flex w-64 shrink-0 snap-start flex-col gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-graphite-300 bg-white p-4 md:w-auto")}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-hue-soft text-hue-ink"><Icon name={iconFor(x.def.key)} /></span>
                    {x.def.status === "planned" ? (
                      <StatusBadge meta={addOnStateMeta.planned} />
                    ) : (
                      <span className="rounded-full bg-graphite-100 px-2.5 py-0.5 text-xs font-medium text-graphite-700">Not for this store type</span>
                    )}
                  </div>
                  <h3 className="font-bold text-navy-900">{x.def.name}</h3>
                  <p className="text-xs font-semibold text-hue-ink">{x.industryName}</p>
                  <p className="text-sm text-graphite-700">{x.def.description}</p>
                  {x.def.status !== "planned" && <p className="text-xs text-graphite-700">Built. It appears here automatically when this store uses the {x.industryName} template.</p>}
                  {x.def.requiresComplianceReview && <p className="text-xs text-warning-700">Not built. Health guidance is regulated, so it needs a compliance review before any work starts.</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
