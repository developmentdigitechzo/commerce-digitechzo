"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { signIn, signOut, signUp } from "@/server/modules/accounts";
import { issueEmailVerification } from "@/server/modules/account-recovery";
import { kickEmailOutbox } from "@/server/modules/email-outbox";
import { logger } from "@/server/logging";
import { DomainError } from "@/server/modules/errors";
import { authLimiters, clientIp } from "@/server/security/rate-limit";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "@/server/auth/session";
import { parseNext, parseStartPath, startDestination } from "@/lib/start-path";
import { formValues, toFormState, type FormState } from "./result";

/**
 * Throttle credential attempts BEFORE any password hashing, so brute force and
 * scrypt CPU/memory exhaustion are both bounded.
 */
async function throttle(email: string | undefined) {
  const ip = clientIp(await headers());
  const emailKey = (email ?? "").trim().toLowerCase();
  const ipOk = await authLimiters.perIp.takeAsync(`ip:${ip}`);
  const emailOk = emailKey ? await authLimiters.perEmail.takeAsync(`${ip}|${emailKey}`) : true;
  // Per-account bucket too: guessing one password from many addresses must still be throttled.
  const accountOk = emailKey ? await authLimiters.perAccount.takeAsync(`acct:${emailKey}`) : true;
  if (!ipOk || !emailOk || !accountOk) {
    throw new DomainError("rate_limited", "Too many attempts. Please wait a minute and try again.");
  }
}

export async function signUpAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name", "email", "organizationName"]);
  try {
    await throttle(values.email);
    const db = await getDb();
    const s = await signUp(db, {
      name: values.name!,
      email: values.email!,
      organizationName: values.organizationName!,
      password: String(fd.get("password") ?? ""),
    });
    await setSessionCookie(s.token, s.expiresAt);
    // Never blocks sign-up: if this fails the banner offers "Send again".
    try {
      await issueEmailVerification(db, s.userId);
      await kickEmailOutbox(db);
    } catch (e) {
      logger.warn("could not queue the verification email at sign-up", { error: e });
    }
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(startDestination(parseStartPath(fd.get("path")), "/app/onboarding"));
}

export async function signInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email"]);
  try {
    await throttle(values.email);
    const db = await getDb();
    const s = await signIn(db, { email: values.email!, password: String(fd.get("password") ?? "") }, parseNext(fd.get("next")));
    // Replace (not accumulate) sessions for this browser.
    const previous = await readSessionToken();
    if (previous) await signOut(db, previous);
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(parseNext(fd.get("next")) ?? startDestination(parseStartPath(fd.get("path")), "/app"));
}

export async function signOutAction(): Promise<void> {
  const token = await readSessionToken();
  if (token) await signOut(await getDb(), token);
  await clearSessionCookie();
  redirect("/login");
}
