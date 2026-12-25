import "server-only";
import { isDomainError } from "@/server/modules/errors";
import { newTraceId } from "@/server/security/crypto";
import { logger } from "@/server/logging";

export interface FormState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Echo of submitted (non-secret) values so the form keeps user input after an error. */
  values?: Record<string, string>;
  referenceId?: string;
  /** Extra non-error output of a successful action (for example a one-time link shown once). */
  data?: Record<string, string>;
}

export const initialFormState: FormState = { ok: false };

/** Converts thrown errors into safe UI state. Internal errors get a reference id, never a stack trace. */
export function toFormState(e: unknown, values?: Record<string, string>): FormState {
  if (isDomainError(e)) {
    return { ok: false, message: e.message, fieldErrors: e.fieldErrors, values };
  }
  // Next.js redirect/notFound are signalled by throwing — let them propagate.
  if (e && typeof e === "object" && "digest" in e && typeof (e as { digest: unknown }).digest === "string") {
    const digest = (e as { digest: string }).digest;
    if (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK")) throw e;
  }
  const referenceId = newTraceId();
  logger.error("server action failed", { referenceId, error: e });
  return {
    ok: false,
    message: `Something failed on our side. Refresh to check the current state before trying again; if it keeps happening, contact support with reference ${referenceId}.`,
    values,
    referenceId,
  };
}

export function formValues(fd: FormData, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = fd.get(k);
    out[k] = typeof v === "string" ? v : "";
  }
  return out;
}
