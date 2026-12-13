"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { CURRENCY_COOKIE, isSelectableCurrency } from "@/lib/locale/currency";

/** Remembers the visitor's chosen display currency. Display only: it never affects what is charged. */
export async function setCurrencyAction(fd: FormData) {
  const value = String(fd.get("currency") ?? "").toUpperCase();
  if (!isSelectableCurrency(value)) return;
  (await cookies()).set(CURRENCY_COOKIE, value, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  revalidatePath("/pricing");
}
