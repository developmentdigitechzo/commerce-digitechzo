import type { Metadata } from "next";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { AUDIT_PAGE_SIZE, listAuditLog, type AuditPage } from "@/server/modules/audit-log";
import { can } from "@/server/tenancy/permissions";
import { Alert, ButtonLink, Card, EmptyState, PageHeader, Select, Input, buttonClass } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { hueClass, type Hue } from "@/lib/page-look";
import { formatDateTime, formatDayKey } from "@/lib/format";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 200);

const LOOKS: [RegExp, Hue, IconName][] = [
  [/^(order|refund|invoice|return)/, "coral", "orders"],
  [/^(product|variant|category|collection|media|inventory|stock)/, "marigold", "products"],
  [/^(store_?front|theme|page|design|brand|template|home)/, "pink", "storefront"],
  [/^(team|member|invit|user|customer|review)/, "violet", "team"],
  [/^(report|day|counter|usage)/, "green", "analytics"],
  [/^(integration|api_key|connector|woo|event)/, "violet", "integrations"],
  [/^(ai|assistant|studio)/, "teal", "ai"],
  [/^store/, "pink", "stores"],
];
/** Icon and colour by the area an action belongs to (decoration; the sentence says what happened). */
function lookFor(action: string): { hue: Hue; icon: IconName } {
  const hit = LOOKS.find(([re]) => re.test(action));
  return hit ? { hue: hit[1], icon: hit[2] } : { hue: "sky", icon: "settings" };
}

function byDay(rows: AuditPage["rows"]) {
  const groups: { day: string; rows: AuditPage["rows"] }[] = [];
  for (const r of rows) {
    const day = r.at.toISOString().slice(0, 10);
    const last = groups.at(-1);
    if (last?.day === day) last.rows.push(r);
    else groups.push({ day, rows: [r] });
  }
  return groups;
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { ctx } = await requireContext();
  if (!can(ctx.role, "audit.read")) {
    return (
      <>
        <PageHeader title="Activity" />
        <Alert tone="info" title="Only owners and admins can see activity">
          Ask a workspace owner or admin if you need to know who changed something.
        </Alert>
      </>
    );
  }
  const filters = { storeId: one(sp.store), actor: one(sp.actor), actionPrefix: one(sp.action), from: one(sp.from), to: one(sp.to) };
  const db = await getDb();
  let page: AuditPage;
  let error: string | null = null;
  try {
    page = await listAuditLog(db, ctx, { ...filters, cursor: one(sp.cursor) || null });
  } catch (e) {
    if (!isDomainError(e) || e.code !== "validation") throw e;
    error = e.message;
    page = await listAuditLog(db, ctx, {});
  }
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ store: page.filters.storeId ?? "", actor: page.filters.actor ?? "", action: page.filters.actionPrefix, from: page.filters.from ?? "", to: page.filters.to ?? "", ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const filtered = Boolean(page.filters.storeId || page.filters.actor || page.filters.actionPrefix || page.filters.from || page.filters.to);
  const field = "flex min-w-0 flex-col gap-1 text-sm font-medium text-graphite-900";

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Activity" }]}
        title="Activity"
        description="Who changed what in this workspace, newest first. Passwords, keys and customer details are never shown here."
      />
      {error && (
        <div className="mb-4">
          <Alert tone="warning" title="Those filters were not used">
            {error}
          </Alert>
        </div>
      )}
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-5 [&>label:nth-child(3)]:col-span-2 lg:[&>label:nth-child(3)]:col-span-1" aria-label="Filter activity">
          <label className={field}>
            Store
            <Select name="store" defaultValue={page.filters.storeId ?? ""}>
              <option value="">All stores</option>
              {page.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </label>
          <label className={field}>
            Person
            <Select name="actor" defaultValue={page.filters.actor ?? ""}>
              <option value="">Everyone</option>
              {page.actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
              <option value="system">DigiTechzo system</option>
              <option value="api_key">Website connection</option>
            </Select>
          </label>
          <label className={field}>
            Action starts with
            <Input name="action" defaultValue={page.filters.actionPrefix} placeholder="order. or product." maxLength={40} autoComplete="off" />
          </label>
          <label className={field}>
            From (UTC date)
            <Input name="from" type="date" defaultValue={page.filters.from ?? ""} />
          </label>
          <label className={field}>
            To (UTC date)
            <Input name="to" type="date" defaultValue={page.filters.to ?? ""} />
          </label>
          <div className="col-span-2 flex flex-wrap gap-2 lg:col-span-5">
            <button type="submit" className={buttonClass("primary", "flex-1 sm:flex-none")}>
              Apply filters
            </button>
            {filtered && (
              <ButtonLink href="/app/settings/activity" variant="ghost">
                Clear filters
              </ButtonLink>
            )}
          </div>
        </form>
      </Card>
      {page.rows.length === 0 ? (
        <EmptyState icon="docs" title={filtered ? "Nothing matches these filters" : "No activity yet"} body={filtered ? "Try fewer filters or a wider date range." : "Changes made in this workspace will appear here."} />
      ) : (
        <div data-testid="activity-table">
          <h2 className="sr-only">Workspace activity</h2>
          {byDay(page.rows).map((g) => (
            <section key={g.day} className="mb-6">
              <h3 className="sticky top-16 z-10 mb-3 inline-block rounded-full bg-navy-900 px-3.5 py-1 text-[0.8125rem] font-semibold text-white sm:top-20">{formatDayKey(g.day)}</h3>
              <ol className="stagger relative flex flex-col gap-2.5 before:absolute before:bottom-6 before:left-[1.3125rem] before:top-6 before:w-0.5 before:bg-graphite-200 before:content-['']">
                {g.rows.map((r) => {
                  const look = lookFor(r.action);
                  return (
                    <li key={r.id} className={`${hueClass[look.hue]} relative flex items-start gap-3`}>
                      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-4 border-canvas bg-hue-soft text-hue-ink">
                        <Icon name={look.icon} size="sm" />
                      </span>
                      <div className="min-w-0 flex-1 rounded-2xl border border-graphite-200 bg-white px-4 py-2.5 shadow-e1">
                        <p className={r.known ? "[overflow-wrap:anywhere] text-sm font-semibold leading-6 text-navy-900" : "break-words font-mono text-xs leading-6 text-navy-900"}>{r.text}</p>
                        <p className="text-xs leading-5 text-graphite-600 [overflow-wrap:anywhere]">
                          {r.actorLabel} · {r.storeName ?? "Whole workspace"} · <time dateTime={r.at.toISOString()} title={formatDateTime(r.at)}>{r.at.toISOString().slice(11, 16)} UTC</time>
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-graphite-600">
        <span>
          Showing up to {AUDIT_PAGE_SIZE} per page{sp.cursor ? "" : ", newest first"}.
        </span>
        <span className="flex gap-2">
          {sp.cursor ? (
            <ButtonLink href={`/app/settings/activity${qs({})}`} variant="secondary">
              Back to newest
            </ButtonLink>
          ) : null}
          {page.nextCursor ? (
            <ButtonLink href={`/app/settings/activity${qs({ cursor: page.nextCursor })}`} variant="secondary" data-testid="older">
              Older activity
            </ButtonLink>
          ) : null}
        </span>
      </div>
    </>
  );
}
