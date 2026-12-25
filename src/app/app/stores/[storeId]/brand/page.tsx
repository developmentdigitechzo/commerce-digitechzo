import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { brandProfileCompleteness, getBrandProfile, listBrandVersions } from "@/server/modules/brand-profile";
import { isDomainError } from "@/server/modules/errors";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { Scene } from "@/components/art";
import { Panel } from "@/components/studio/panel";
import { formatDateTime } from "@/lib/format";
import { BrandForm } from "./brand-form";
import { RestoreForm } from "./restore-form";
import { S } from "./strings";

export const metadata = { title: "Brand profile" };

export default async function BrandPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: S.title }];
  if (!can(ctx.role, "brand.read")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title={S.title} />
        <EmptyState title={S.noAccess} body={S.noAccessBody} action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>} />
      </>
    );
  }
  const [profile, versions] = await Promise.all([getBrandProfile(db, ctx, store.id), listBrandVersions(db, ctx, store.id, { limit: 20 })]);
  const completeness = brandProfileCompleteness(profile.content);
  const canManage = can(ctx.role, "brand.manage");

  return (
    <>
      <PageHeader breadcrumb={crumbs} title={S.title} />
      <div className="flex flex-col gap-6">
        <section className="hue-violet overflow-hidden rounded-[var(--radius-panel)] bg-white shadow-e2 lg:grid lg:grid-cols-[1fr_1.1fr]">
          <div className="p-5 sm:p-7">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[2.5rem] font-bold leading-none tracking-[-0.05em] text-navy-900" data-testid="completeness">{S.completeness(completeness.percent)}</span>
              <span className="shrink-0 text-sm font-medium text-graphite-600 tabular">{completeness.filled} of {completeness.total}</span>
            </div>
            <div className="stagger mt-5 flex h-9 gap-1.5" role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label={S.completeness(completeness.percent)}>
              {Array.from({ length: completeness.total }, (_, i) => (
                <span key={i} className={`flex-1 rounded-lg ${i < completeness.filled ? "bg-hue" : "border-2 border-dashed border-graphite-300"}`} />
              ))}
            </div>
            <p className="mt-4 text-sm leading-6 text-graphite-700">
              {completeness.missing.length === 0 ? S.allDone : `${S.missingTitle}: ${completeness.missing.join(", ")}.`}
            </p>
          </div>
          <div className="flex items-center gap-5 bg-hue-soft p-5 sm:p-7" data-testid="brand-notes">
            <Scene name="ai" className="h-24 shrink-0 max-sm:hidden" />
            <div>
              <p className="text-base font-bold leading-6 tracking-[-0.01em] text-navy-900">{S.intro}</p>
              <p className="mt-2 text-[0.8125rem] leading-5 text-graphite-700" data-testid="privacy-note">{S.privacyNote}</p>
              <p className="mt-2 text-[0.8125rem] leading-5 text-graphite-700">{S.notBuiltNote}</p>
            </div>
          </div>
        </section>

        <BrandForm storeId={store.id} initial={profile.content} version={profile.version} saved={profile.saved} canManage={canManage} />

        <Panel hue="sky" scene="count" title={S.historyTitle}>
          <div className="flex flex-col gap-3" data-testid="version-history">
            {versions.length === 0 ? (
              <p className="text-sm text-graphite-700">{S.historyEmpty}</p>
            ) : (
              <>
                {canManage && <p className="text-xs text-graphite-500">{S.restoreHint}</p>}
                <ul className="relative grid gap-5 before:absolute before:bottom-4 before:left-[0.4375rem] before:top-4 before:border-l-[3px] before:border-dotted before:border-hue">
                  {versions.map((v) => (
                    <li key={v.version} className={`relative flex flex-col gap-2 pl-8 before:absolute before:left-0 before:top-1 before:h-[1.0625rem] before:w-[1.0625rem] before:rounded-full before:ring-4 before:ring-white ${v.version === profile.version ? "before:bg-hue" : "before:bg-graphite-300"}`} data-testid={`brand-version-${v.version}`}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-base font-bold text-navy-900">{S.versionLabel(v.version)}</span>
                        {v.version === profile.version && <span className="rounded-full bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700">{S.current}</span>}
                        <span className="text-xs text-graphite-500">{formatDateTime(v.createdAt, store.timezone)}</span>
                      </div>
                      <p className="text-xs text-graphite-700">
                        {v.action === "revert" && v.revertedFromVersion ? `${S.restoredFrom(v.revertedFromVersion)}. ` : ""}
                        {v.changedFields.length > 0 ? `${S.changed}: ${v.changedFields.map((f) => S.fieldNames[f] ?? f).join(", ")}` : ""}
                      </p>
                      {canManage && v.version !== profile.version && <RestoreForm storeId={store.id} version={v.version} currentVersion={profile.version} />}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}
