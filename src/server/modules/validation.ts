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

const INVISIBLE = /[\u200B-\u200F\u2028-\u202F\u2060-\u206F\u00AD\uFEFF]/g;

/** Trimmed text that must contain at least `min` VISIBLE characters (zero-width characters don't count). */
export function visibleText(min: number, max: number, minMessage: string) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((v) => [...v.replace(INVISIBLE, "").trim()].length >= min, minMessage);
}
