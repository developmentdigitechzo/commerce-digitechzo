"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireSession, readSessionToken, setSessionCookie } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { signOut } from "@/server/modules/accounts";
import { issueEmailVerification, requestPasswordReset, resetPassword, verifyEmail } from "@/server/modules/account-recovery";
import { logger } from "@/server/logging";
import { kickEmailOutbox } from "@/server/modules/email-outbox";
import { DomainError } from "@/server/modules/errors";
import { acceptInvitationAsNewUser, acceptInvitationAsSignedInUser, acceptInvitationWithPassword, type AcceptedInvitation } from "@/server/modules/team";
import { accountLimiters } from "@/server/security/account-limiters";
import { authLimiters, clientIp } from "@/server/security/rate-limit";
import { sha256 } from "@/server/security/crypto";
import { formValues, toFormState, type FormState } from "./result";

const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";

async function ip() {
  return clientIp(await headers());
}

/** Same answer for every address: nothing tells a stranger whether an account exists. */
const FORGOT_PASSWORD_MESSAGE =
  "If an account exists for that address, we have queued an email with a link to choose a new password. The link works once and expires in 1 hour.";

export async function forgotPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email"]);
  try {
    const email = values.email!.trim().toLowerCase();
    const addr = await ip();
    const ipOk = await accountLimiters.resetPerIp.takeAsync(`ip:${addr}`);
    const emailOk = await accountLimiters.resetPerEmail.takeAsync(`email:${email}`);
    if (!ipOk || !emailOk) throw new DomainError("rate_limited", TOO_MANY);
    const db = await getDb();
    await requestPasswordReset(db, email);
    await kickEmailOutbox(db);
    return { ok: true, message: FORGOT_PASSWORD_MESSAGE, values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    if (!(await accountLimiters.tokenPerIp.takeAsync(`ip:${await ip()}`))) throw new DomainError("rate_limited", TOO_MANY);
    const db = await getDb();
    const password = String(fd.get("password") ?? "");
    if (password !== String(fd.get("confirm") ?? "")) {
      throw new DomainError("validation", "Please correct the highlighted fields.", { confirm: "The two passwords do not match." });
    }
    await resetPassword(db, String(fd.get("token") ?? ""), password);
    await kickEmailOutbox(db);
  } catch (e) {
    return toFormState(e);
  }
  redirect("/login?reason=password-reset");
}

export async function confirmEmailAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    if (!(await accountLimiters.tokenPerIp.takeAsync(`ip:${await ip()}`))) throw new DomainError("rate_limited", TOO_MANY);
    await verifyEmail(await getDb(), String(fd.get("token") ?? ""));
    return { ok: true, message: "Your email address is confirmed." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function resendVerificationAction(_prev: FormState): Promise<FormState> {
  try {
    const session = await requireSession();
    if (!(await accountLimiters.verifyResend.takeAsync(`user:${session.user.id}`))) throw new DomainError("rate_limited", "Please wait a couple of minutes before asking for another email.");
    const db = await getDb();
    const r = await issueEmailVerification(db, session.user.id);
    if (r.alreadyVerified) return { ok: true, message: "Your email address is already confirmed. Refresh the page." };
    await kickEmailOutbox(db);
    return { ok: true, message: "A new confirmation link is queued." };
  } catch (e) {
    return toFormState(e);
  }
}

/* ---------------------------------------------------------------- invitations */

async function startSession(accepted: AcceptedInvitation) {
  // Replace (not accumulate) this browser's session.
  const previous = await readSessionToken();
  if (previous) await signOut(await getDb(), previous);
  await setSessionCookie(accepted.token, accepted.expiresAt);
}

async function inviteThrottle(token: string, password = false) {
  const addr = await ip();
  if (!(await accountLimiters.tokenPerIp.takeAsync(`ip:${addr}`))) throw new DomainError("rate_limited", TOO_MANY);
  if (password && !(await authLimiters.perEmail.takeAsync(`${addr}|invite:${sha256(token).slice(0, 16)}`))) {
    throw new DomainError("rate_limited", TOO_MANY);
  }
}

export async function acceptInviteNewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name"]);
  try {
    const token = String(fd.get("token") ?? "");
    await inviteThrottle(token);
    const db = await getDb();
    const joined = await acceptInvitationAsNewUser(db, token, { name: values.name!, password: String(fd.get("password") ?? "") });
    await startSession(joined);
    // Never blocks joining: if this fails the banner offers "Send again".
    try {
      await issueEmailVerification(db, joined.userId);
      await kickEmailOutbox(db);
    } catch (e) {
      logger.warn("could not queue the verification email after an invitation", { error: e });
    }
  } catch (e) {
    return toFormState(e, values);
  }
  redirect("/app");
}

export async function acceptInviteSignInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const token = String(fd.get("token") ?? "");
    await inviteThrottle(token, true);
    await startSession(await acceptInvitationWithPassword(await getDb(), token, String(fd.get("password") ?? "")));
  } catch (e) {
    return toFormState(e);
  }
  redirect("/app");
}

export async function acceptInviteSignedInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const session = await requireSession();
    const token = String(fd.get("token") ?? "");
    await inviteThrottle(token);
    await startSession(await acceptInvitationAsSignedInUser(await getDb(), token, session.user.id));
  } catch (e) {
    return toFormState(e);
  }
  redirect("/app");
}
