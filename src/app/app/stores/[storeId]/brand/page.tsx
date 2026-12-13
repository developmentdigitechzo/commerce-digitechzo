import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { brandProfileCompleteness, getBrandProfile, listBrandVersions } from "@/server/modules/brand-profile";
import { isDomainError } from "@/server/modules/errors";
import { Alert, ButtonLink, Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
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
      <div className="flex flex-col gap-5">
        <p className="max-w-2xl text-sm text-graphite-700">{S.intro}</p>
        <div className="flex flex-col gap-2" data-testid="brand-notes">
          <Alert tone="info">
            <span data-testid="privacy-note">{S.privacyNote}</span>
          </Alert>
          <p className="text-xs text-graphite-500">{S.notBuiltNote}</p>
        </div>

        <Card>
          <div className="flex flex-col gap-2 px-4 py-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-navy-900" data-testid="completeness">{S.completeness(completeness.percent)}</span>
              <span className="text-xs text-graphite-500">{completeness.filled} of {completeness.total}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-graphite-200" role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label={S.completeness(completeness.percent)}>
              <div className="h-full bg-accent-600" style={{ width: `${completeness.percent}%` }} />
            </div>
            <p className="text-xs text-graphite-700">
              {completeness.missing.length === 0 ? S.allDone : `${S.missingTitle}: ${completeness.missing.join(", ")}.`}
            </p>
          </div>
        </Card>

        <BrandForm storeId={store.id} initial={profile.content} version={profile.version} saved={profile.saved} canManage={canManage} />

        <Card>
          <div className="flex flex-col gap-3 px-4 py-4" data-testid="version-history">
            <SectionTitle icon="settings">{S.historyTitle}</SectionTitle>
            {versions.length === 0 ? (
              <p className="text-sm text-graphite-700">{S.historyEmpty}</p>
            ) : (
              <>
                {canManage && <p className="text-xs text-graphite-500">{S.restoreHint}</p>}
                <ul className="divide-y divide-graphite-200">
                  {versions.map((v) => (
                    <li key={v.version} className="flex flex-col gap-2 py-3" data-testid={`brand-version-${v.version}`}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-sm font-medium text-graphite-900">{S.versionLabel(v.version)}</span>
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
        </Card>
        <p className="flex items-center gap-2 text-xs text-graphite-500">
          <Icon name="info" size="sm" /> {S.privacyNote}
        </p>
      </div>
    </>
  );
}
