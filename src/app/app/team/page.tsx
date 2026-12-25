import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { emailDeliveryState } from "@/server/email/provider";
import { deliveryLabel } from "@/server/modules/email-outbox";
import { listTeam, ROLE_LABELS } from "@/server/modules/team";
import { can } from "@/server/tenancy/permissions";
import { formatDateTime } from "@/lib/format";
import { Alert, Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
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

      <Card className="mb-5">
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="add">Invite someone</SectionTitle>
        </div>
        <div className="p-4">
          {team.assignable.length === 0 ? (
            <p className="text-sm text-graphite-700">Your role cannot invite people.</p>
          ) : (
            <InviteForm roles={team.assignable.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} verified={team.inviterVerified} />
          )}
        </div>
      </Card>

      <Card className="mb-5">
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="messages">Pending invitations ({team.invitations.length})</SectionTitle>
        </div>
        {team.invitations.length === 0 ? (
          <p className="px-4 py-6 text-sm text-graphite-700" data-testid="no-pending">No pending invitations. Invite someone above.</p>
        ) : (
          <ul className="divide-y divide-graphite-200" data-testid="pending-list">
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
      </Card>

      <Card>
        <div className="border-b border-graphite-200 px-4 py-3">
          <SectionTitle icon="team">Members ({team.members.length})</SectionTitle>
        </div>
        <ul className="divide-y divide-graphite-200" data-testid="member-list">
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
      </Card>
    </>
  );
}
