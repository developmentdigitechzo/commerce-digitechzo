"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { signIn, signOut, signUp } from "@/server/modules/accounts";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "@/server/auth/session";
import { formValues, toFormState, type FormState } from "./result";

export async function signUpAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["name", "email", "organizationName"]);
  try {
    const s = await signUp(await getDb(), {
      name: values.name!,
      email: values.email!,
      organizationName: values.organizationName!,
      password: String(fd.get("password") ?? ""),
    });
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return toFormState(e, values);
  }
  redirect("/app/onboarding");
}

export async function signInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["email"]);
  try {
    const s = await signIn(await getDb(), { email: values.email!, password: String(fd.get("password") ?? "") });
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return toFormState(e, values);
  }
  redirect("/app");
}

export async function signOutAction(): Promise<void> {
  const token = await readSessionToken();
  if (token) await signOut(await getDb(), token);
  await clearSessionCookie();
  redirect("/login");
}
