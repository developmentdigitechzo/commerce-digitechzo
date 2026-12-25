import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { emailDeliveryState } from "@/server/email/provider";
import { deliveryLabel } from "@/server/modules/email-outbox";
import { listTeam, ROLE_LABELS } from "@/server/modules/team";
import { can } from "@/server/tenancy/permissions";
import { formatDateTime } from "@/lib/format";
import { Alert, EmptyState, PageHeader } from "@/components/ui";
import { BlockTitle, HuePanel } from "@/components/living/pieces";
import { InvitationRow, InviteForm, MemberRow } from "./team-client";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "team.read")) {
    return (
      <>
        <PageHeader title="Team" breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Team" }]} />
        <EmptyState icon="team" title="Team settings are for owners and admins" body="Ask your workspace owner if you need a change to who has access." />
      </>
    );
  }
  const now = new Date();
  const team = await listTeam(await getDb(), ctx, now);
  const delivery = emailDeliveryState();

  return (
    <>
      <PageHeader
        title="Team"
        description="Invite people to this workspace and choose what each person can do."
        breadcrumb={[{ label: "Workspace", href: "/app" }, { label: "Team" }]}
      />

      {delivery === "not_configured" && (
        <div className="mb-4">
          <Alert tone="warning" title="Email sending is not connected yet">
            Invitation emails stay queued and nobody receives them. After you invite someone, copy the link shown once and send it yourself.
          </Alert>
        </div>
      )}
      {delivery === "fake" && (
        <div className="mb-4">
          <Alert tone="info" title="Test mode">
            Emails are saved to a developer inbox and not delivered to anyone. Copy the link shown after inviting to share it yourself.
          </Alert>
        </div>
      )}

      {/* The crew: everyone who can open this workspace. */}
      <section className="mb-8">
        <BlockTitle title={`Members (${team.members.length})`} />
        <ul className="stagger grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="member-list">
          {team.members.map((m) => {
            const editable = team.assignable.includes(m.role) && (!m.isYou || ctx.role === "owner");
            return (
              <MemberRow
                key={m.userId}
                userId={m.userId}
                name={m.name}
                email={m.email}
                role={m.role}
                roleLabel={ROLE_LABELS[m.role]}
                isYou={m.isYou}
                canChangeRole={editable}
                canRemove={editable && !m.isYou}
                roles={team.assignable.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              />
            );
          })}
        </ul>
      </section>

      <HuePanel hue="violet" className="mb-8 sm:p-6">
        <div className="mb-4 flex items-center gap-4">
          <Envelope className="w-20 shrink-0 sm:w-24" />
          <div>
            <h2 className="text-xl font-bold tracking-[-0.025em] text-navy-900">Invite someone</h2>
            <p className="mt-0.5 text-sm text-graphite-700">They join with their own password and only see what their role allows.</p>
          </div>
        </div>
        {team.assignable.length === 0 ? (
          <p className="text-sm text-graphite-700">Your role cannot invite people.</p>
        ) : (
          <div className="rounded-2xl bg-white p-4 sm:p-5">
            <InviteForm roles={team.assignable.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} verified={team.inviterVerified} />
          </div>
        )}
      </HuePanel>

      <section>
        <BlockTitle title={`Pending invitations (${team.invitations.length})`} />
        {team.invitations.length === 0 ? (
          <p className="rounded-[var(--radius-card)] border-2 border-dashed border-graphite-300 px-5 py-5 text-sm text-graphite-700" data-testid="no-pending">
            No pending invitations. Invite someone above.
          </p>
        ) : (
          <ul className="stagger grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="pending-list">
            {team.invitations.map((i) => {
              const label = deliveryLabel(i.emailStatus, i.emailProvider);
              return (
                <InvitationRow
                  key={i.id}
                  id={i.id}
                  email={i.email}
                  roleLabel={ROLE_LABELS[i.role]}
                  expired={i.expired}
                  expiresText={formatDateTime(i.expiresAt)}
                  deliveryText={label.text}
                  deliveryTone={label.tone}
                  canManage={team.assignable.includes(i.role)}
                />
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

/** Decorative: a letter that peeks out of its envelope. */
function Envelope({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 100 84" className={`art ${className ?? ""}`}>
      <path d="M8 34 50 6l42 28v44H8z" fill="var(--h-ink)" />
      <g className="animate-bob">
        <rect x="20" y="16" width="60" height="50" rx="7" fill="#fff" />
        <circle cx="40" cy="34" r="3.2" fill="#0b1b33" className="animate-blink" />
        <circle cx="60" cy="34" r="3.2" fill="#0b1b33" className="animate-blink" />
        <path d="M43 43q7 5 14 0" fill="none" stroke="#0b1b33" strokeWidth="3" strokeLinecap="round" />
      </g>
      <path d="M8 36l42 24 42-24v36a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7z" fill="var(--h)" />
      <circle cx="90" cy="14" r="5" fill="#ffb52e" className="animate-twinkle" />
    </svg>
  );
}
