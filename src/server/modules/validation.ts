import { z } from "zod";

/** Flattens zod issues into { field: firstMessage } for form display. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/** NUL and other control characters (tab and newline excepted): PostgreSQL rejects NUL outright, the rest is never wanted in names. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
export const noControlChars = (v: string) => !CONTROL.test(v);

const INVISIBLE = /[\u200B-\u200F\u2028-\u202F\u2060-\u206F\u00AD\uFEFF]/g;

/** Trimmed text that must contain at least `min` VISIBLE characters (zero-width characters don't count). */
export function visibleText(min: number, max: number, minMessage: string) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((v) => !CONTROL.test(v), "Remove control characters from this text.")
    .refine((v) => [...v.replace(INVISIBLE, "").trim()].length >= min, minMessage);
}
