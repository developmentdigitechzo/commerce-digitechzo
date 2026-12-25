/**
 * Report date ranges (pure). A "day" is a calendar day in the STORE's time zone (see dashboard-range.ts).
 * Presets are today plus the previous N-1 whole days. A custom range is two dates, inclusive, at most 366 days,
 * not in the future. Anything else is refused with a plain-language message; nothing is silently clamped.
 */
import { addDays, localDayKey, safeTimeZone } from "./dashboard-range";

export const REPORT_PRESETS = [7, 30, 90] as const;
export const REPORT_MAX_DAYS = 366;
export const DEFAULT_REPORT_PRESET = 30;

export interface ReportRangeInput {
  /** "7" | "30" | "90" | "custom" */
  range?: string | null;
  from?: string | null;
  to?: string | null;
}

export interface ResolvedReportRange {
  kind: "7" | "30" | "90" | "custom";
  fromDay: string;
  toDay: string;
  days: number;
  timeZone: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDay(s: string | null | undefined): s is string {
  if (typeof s !== "string" || !DAY_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2000;
}

/** Whole days between two day keys (b - a). */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number) as [number, number, number];
  const [yb, mb, db] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

export type RangeResult = { ok: true; range: ResolvedReportRange } | { ok: false; message: string };

export function resolveReportRange(input: ReportRangeInput, now: Date, timeZone: string | null | undefined): RangeResult {
  const tz = safeTimeZone(timeZone);
  const today = localDayKey(now, tz);
  const kind = input.range ?? String(DEFAULT_REPORT_PRESET);
  if (kind === "7" || kind === "30" || kind === "90") {
    const n = Number(kind);
    return { ok: true, range: { kind, fromDay: addDays(today, -(n - 1)), toDay: today, days: n, timeZone: tz } };
  }
  if (kind !== "custom") return { ok: false, message: "Choose 7, 30 or 90 days, or a custom date range." };
  if (!validDay(input.from) || !validDay(input.to)) return { ok: false, message: "Enter a start date and an end date." };
  if (input.from > input.to) return { ok: false, message: "The start date must be on or before the end date." };
  if (input.to > today) return { ok: false, message: "The end date cannot be in the future." };
  const days = daysBetween(input.from, input.to) + 1;
  if (days > REPORT_MAX_DAYS) return { ok: false, message: `Choose at most ${REPORT_MAX_DAYS} days at a time.` };
  return { ok: true, range: { kind: "custom", fromDay: input.from, toDay: input.to, days, timeZone: tz } };
}
