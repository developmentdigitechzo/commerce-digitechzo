"use server";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPlatformEnabled } from "@/lib/platform-flag";
import { clearPlatformSessionCookie, readPlatformToken, setPlatformSessionCookie } from "@/server/auth/platform-session";
import { getDb } from "@/server/db/client";
import { platformSignIn, platformSignOut } from "@/server/modules/platform-auth";
import { clientIp } from "@/server/security/rate-limit";
import { formValues, toFormState, type FormState } from "./result";

export async function platformSignInAction(_prev: FormState, fd: FormData): Promise<FormState> {
  if (!isPlatformEnabled()) notFound();
  const values = formValues(fd, ["email"]);
  try {
    const s = await platformSignIn(await getDb(), {
      email: values.email!,
      password: String(fd.get("password") ?? ""),
      ip: clientIp(await headers()),
    });
    await setPlatformSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    return toFormState(e, values);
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
