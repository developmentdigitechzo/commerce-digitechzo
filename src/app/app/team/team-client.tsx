"use client";

import { useActionState, useState } from "react";
import { changeRoleAction, inviteAction, removeMemberAction, resendInviteAction, revokeInviteAction } from "@/server/actions/team";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { Icon } from "@/components/icons";
import { Face } from "@/components/living/pieces";

type RoleOption = { value: string; label: string };

function OneTimeLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 animate-pop rounded-2xl border border-graphite-200 bg-graphite-50 p-3.5" data-testid="invite-link-panel">
      <p className="text-xs text-graphite-700">Invitation link. It is shown only now; we store just a fingerprint. Anyone with it can join, so send it only to the person invited.</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          aria-label="Invitation link"
          data-testid="invite-link"
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="min-h-11 w-full rounded-md border border-graphite-400 bg-white px-3 text-base md:min-h-10 md:text-sm"
        />
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          <Icon name={copied ? "check" : "copy"} size="sm" />
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}

export function InviteForm({ roles, verified }: { roles: RoleOption[]; verified: boolean }) {
  const [state, form] = useKeptForm(inviteAction, { resetOnSuccess: true });
  const fe = state.fieldErrors ?? {};
  return (
    <form {...form} className="flex flex-col gap-3" noValidate>
      {!verified && (
        <Alert tone="warning" title="Confirm your email first">
          You can invite people after you confirm your own email address. Use the banner at the top of the page to get a new link.
        </Alert>
      )}
      {state.message && (state.ok ? <Alert tone="success">{state.message}</Alert> : <Alert>{state.message}</Alert>)}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Field label="Email address" name="email" error={fe.email}>
          <Input key={state.ok ? "reset" : "keep"} name="email" type="email" autoComplete="off" defaultValue={state.ok ? "" : state.values?.email} invalid={!!fe.email} required disabled={!verified} />
        </Field>
        <Field label="Role" name="role" error={fe.role}>
          <Select name="role" defaultValue={state.values?.role ?? "staff"} invalid={!!fe.role} disabled={!verified}>
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
        <SubmitButton pendingLabel="Saving…" disabled={!verified}>
          Send invitation
        </SubmitButton>
      </div>
      {state.ok && state.data?.link && <OneTimeLink link={state.data.link} />}
    </form>
  );
}

const toneText = { success: "text-success-700", warning: "text-warning-700", danger: "text-danger-700", info: "text-info-700" } as const;

export function InvitationRow(p: {
  id: string;
  email: string;
  roleLabel: string;
  expired: boolean;
  expiresText: string;
  deliveryText: string;
  deliveryTone: "success" | "warning" | "danger" | "info";
  canManage: boolean;
}) {
  const [resend, resendAction] = useActionState(resendInviteAction, { ok: false });
  const [revoke, revokeAction] = useActionState(revokeInviteAction, { ok: false });
  return (
    <li className="rounded-[var(--radius-card)] border-2 border-dashed border-graphite-300 bg-white p-4" data-testid="pending-row">
      <div className="flex flex-col gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Face seed={p.email} asleep className="h-12 w-12" />
          <div className="min-w-0">
          <div className="break-all text-[0.9375rem] font-bold text-navy-900">{p.email}</div>
          <div className="text-xs leading-5 text-graphite-700">
            {p.roleLabel} · {p.expired ? <span className="font-medium text-warning-700">Expired {p.expiresText}</span> : <>Expires {p.expiresText}</>}
          </div>
          <div className={`text-xs leading-5 ${toneText[p.deliveryTone]}`}>{p.deliveryText}</div>
          </div>
        </div>
        {p.canManage && (
          <div className="flex flex-wrap gap-2">
            <form action={resendAction}>
              <input type="hidden" name="invitationId" value={p.id} />
              <SubmitButton variant="secondary" size="sm" pendingLabel="Resending…">
                Resend
              </SubmitButton>
            </form>
            <form action={revokeAction}>
              <input type="hidden" name="invitationId" value={p.id} />
              <SubmitButton variant="danger" size="sm" pendingLabel="Revoking…">
                Revoke
              </SubmitButton>
            </form>
          </div>
        )}
      </div>
      {(resend.message || revoke.message) && (
        <div className="mt-2">
          {resend.message && (resend.ok ? <Alert tone="success">{resend.message}</Alert> : <Alert>{resend.message}</Alert>)}
          {revoke.message && !revoke.ok && <Alert>{revoke.message}</Alert>}
          {resend.ok && resend.data?.link && <OneTimeLink link={resend.data.link} />}
        </div>
      )}
    </li>
  );
}

export function MemberRow(p: {
  userId: string;
  name: string;
  email: string;
  role: string;
  roleLabel: string;
  isYou: boolean;
  canChangeRole: boolean;
  canRemove: boolean;
  roles: RoleOption[];
}) {
  const [roleState, roleAction] = useActionState(changeRoleAction, { ok: false });
  const [removeState, removeAction] = useActionState(removeMemberAction, { ok: false });
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="rounded-[var(--radius-card)] border border-graphite-200 bg-white p-4 shadow-e1" data-testid="member-row">
      <div className="flex flex-col gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <Face seed={p.email} className="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <div className="break-words text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900">
              {p.name} {p.isYou && <span className="text-sm font-normal text-graphite-600">(you)</span>}
            </div>
            <div className="break-all text-[0.8125rem] text-graphite-600">{p.email}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.canChangeRole ? (
            <form action={roleAction} className="flex items-center gap-2">
              <input type="hidden" name="userId" value={p.userId} />
              <label className="sr-only" htmlFor={`role-${p.userId}`}>
                Role for {p.name}
              </label>
              <Select key={p.role} name="role" id={`role-${p.userId}`} defaultValue={p.role}>
                {p.roles.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
              <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">
                Save role
              </SubmitButton>
            </form>
          ) : (
            <span className="hue-violet rounded-full bg-hue-soft px-3 py-1 text-xs font-bold text-hue-ink">{p.roleLabel}</span>
          )}
          {p.canRemove &&
            (confirming ? (
              <form action={removeAction} className="flex items-center gap-2">
                <input type="hidden" name="userId" value={p.userId} />
                <SubmitButton variant="danger" size="sm" pendingLabel="Removing…">
                  Confirm remove
                </SubmitButton>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <Button type="button" variant="danger" size="sm" onClick={() => setConfirming(true)}>
                Remove
              </Button>
            ))}
        </div>
      </div>
      {(roleState.message || removeState.message) && (
        <div className="mt-2">
          {roleState.message && (roleState.ok ? <Alert tone="success">{roleState.message}</Alert> : <Alert>{roleState.message}</Alert>)}
          {removeState.message && !removeState.ok && <Alert>{removeState.message}</Alert>}
        </div>
      )}
    </li>
  );
}
