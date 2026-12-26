"use server";

import { emailDeliveryState } from "@/server/email/provider";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { DomainError } from "@/server/modules/errors";
import { kickEmailOutbox } from "@/server/modules/email-outbox";
import { changeMemberRole, createInvitation, removeMember, resendInvitation, revokeInvitation, ROLE_LABELS } from "@/server/modules/team";
import { accountLimiters } from "@/server/security/account-limiters";
import { formValues, toFormState, type FormState } from "./result";

/** Identity and workspace always come from the session; the form only names the target row. */
async function inviteBudget(tenantId: string) {
  if (!(await accountLimiters.invitePerTenant.takeAsync(tenantId))) {
    throw new DomainError("rate_limited", "You have sent many invitations in a short time. Please wait a few minutes.");
  }
}

export async function inviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email", "role"]);
  try {
    const { ctx } = await requireContext();
    await inviteBudget(ctx.tenantId);
    const db = await getDb();
    const inv = await createInvitation(db, ctx, { email: values.email!, role: values.role! });
    await kickEmailOutbox(db);
    revalidatePath("/app/team");
    return {
      ok: true,
      message: `Invitation saved for ${inv.email} as ${ROLE_LABELS[inv.role]}. ${emailDeliveryState() === "not_configured" ? "No email is sent: copy the link and share it yourself." : "See its email status in the pending list below."}`,
      data: { link: inv.acceptUrl, email: inv.email },
    };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function resendInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    await inviteBudget(ctx.tenantId);
    const db = await getDb();
    const inv = await resendInvitation(db, ctx, String(fd.get("invitationId") ?? ""));
    await kickEmailOutbox(db);
    revalidatePath("/app/team");
    return { ok: true, message: `New invitation saved for ${inv.email}. The old link no longer works.`, data: { link: inv.acceptUrl, email: inv.email } };
  } catch (e) {
    return toFormState(e);
  }
}

export async function revokeInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    await revokeInvitation(await getDb(), ctx, String(fd.get("invitationId") ?? ""));
    revalidatePath("/app/team");
    return { ok: true, message: "Invitation revoked. Its link no longer works." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function changeRoleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["role"]);
  try {
    const { ctx } = await requireContext();
    const r = await changeMemberRole(await getDb(), ctx, String(fd.get("userId") ?? ""), values.role!);
    revalidatePath("/app/team");
    return { ok: true, message: `Role changed to ${ROLE_LABELS[r.role]}.`, values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function removeMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    await removeMember(await getDb(), ctx, String(fd.get("userId") ?? ""));
    revalidatePath("/app/team");
    return { ok: true, message: "Member removed. They can no longer open this workspace." };
  } catch (e) {
    return toFormState(e);
  }
}
