"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { isPlatformEnabled } from "@/lib/platform-flag";
import {
  requirePlatformAdmin,
  clearPlatformPendingCookie,
  clearPlatformSessionCookie,
  readPlatformPendingToken,
  readPlatformToken,
  setPlatformPendingCookie,
  setPlatformSessionCookie,
} from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { setTenantLimit } from "@/server/modules/platform-limits";
import { platformSignIn, platformSignOut } from "@/server/modules/platform-auth";
import { confirmPlatformEnrolment, finishPlatformEnrolment, verifyPlatformSecondStep } from "@/server/modules/platform-2fa";
import { clientIp } from "@/server/security/rate-limit";
import { formValues, toFormState, type FormState } from "./result";

/** Step 1: password. Success never signs in; it sends the browser to the second step (or to enrolment). */
export async function platformSignInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  if (!isPlatformEnabled()) notFound();
  const values = formValues(fd, ["email"]);
  let next: "verify" | "enrol";
  try {
    const c = await platformSignIn(await getDb(), {
      email: values.email!,
      password: String(fd.get("password") ?? ""),
      ip: clientIp(await headers()),
    });
    await setPlatformPendingCookie(c.token, c.expiresAt);
    next = c.next;
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(next === "verify" ? "/platform/login/verify" : "/platform/login/enrol");
}

/** Step 2: authenticator code or recovery code. The code is never echoed back to the form. */
export async function platformVerifyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  if (!isPlatformEnabled()) notFound();
  try {
    const s = await verifyPlatformSecondStep(await getDb(), {
      token: (await readPlatformPendingToken()) ?? "",
      code: fd.get("code"),
      ip: clientIp(await headers()),
    });
    await setPlatformSessionCookie(s.token, s.expiresAt);
    await clearPlatformPendingCookie();
  } catch (e) {
    return toFormState(e);
  }
  redirect("/platform");
}

export interface EnrolFormState extends FormState {
  /** Shown once, in this one response. Only hashes are stored. */
  recoveryCodes?: string[];
}

/** Enrolment: confirm the first code. Returns the recovery codes once; no session yet. */
export async function platformConfirmEnrolmentAction(_prev: EnrolFormState, fd: FormData): Promise<EnrolFormState> {
  if (!isPlatformEnabled()) notFound();
  try {
    const r = await confirmPlatformEnrolment(await getDb(), {
      token: (await readPlatformPendingToken()) ?? "",
      code: fd.get("code"),
      ip: clientIp(await headers()),
    });
    return { ok: true, recoveryCodes: r.recoveryCodes };
  } catch (e) {
    return toFormState(e);
  }
}

/** Enrolment: the admin confirmed they saved the recovery codes. Creates the session. */
export async function platformFinishEnrolmentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  if (!isPlatformEnabled()) notFound();
  if (fd.get("saved") !== "yes") {
    return { ok: false, message: "Tick the box to confirm you saved your recovery codes.", fieldErrors: { saved: "Confirm you saved the codes." } };
  }
  try {
    const s = await finishPlatformEnrolment(await getDb(), {
      token: (await readPlatformPendingToken()) ?? "",
      ip: clientIp(await headers()),
    });
    await setPlatformSessionCookie(s.token, s.expiresAt);
    await clearPlatformPendingCookie();
  } catch (e) {
    return toFormState(e);
  }
  redirect("/platform");
}

export async function platformSignOutAction(): Promise<void> {
  if (!isPlatformEnabled()) notFound();
  const token = await readPlatformToken();
  if (token) await platformSignOut(await getDb(), token);
  await clearPlatformSessionCookie();
  redirect("/platform/login");
}

/** Platform staff only: edit one organization limit. Identity comes from the staff session, never from the form. */
export async function platformSetLimitAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const values = formValues(fd, ["tenantId", "limitKey", "mode", "value", "warnPct", "reason"]);
  try {
    const toInt = (v: string | undefined) => (v && v.trim() !== "" ? Number(v) : undefined);
    const value = toInt(values.value);
    const warn = toInt(values.warnPct);
    if ((value !== undefined && !Number.isInteger(value)) || (warn !== undefined && !Number.isInteger(warn))) {
      return { ok: false, message: "Use whole numbers only.", fieldErrors: { value: "Use a whole number." }, values };
    }
    await setTenantLimit(await getDb(), admin, {
      tenantId: values.tenantId!,
      limitKey: values.limitKey!,
      mode: values.mode === "remove" ? "remove" : "set",
      value,
      warnPct: warn ?? null,
      reason: values.reason!,
    });
    revalidatePath(`/platform/tenants/${values.tenantId}/limits`);
    return { ok: true, message: values.mode === "remove" ? "Limit removed. This organization is now unlimited for that item." : "Limit saved." };
  } catch (e) {
    return toFormState(e, { ...values, reason: values.reason ?? "" });
  }
}
