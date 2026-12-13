/**
 * Quiet hours, evaluated in the STORE's timezone (pure: no DB, no clock).
 *
 * A rule is a local-time window [start, end). If start > end it wraps midnight (21:00-09:00). All
 * conversions go through Intl, so DST shifts and day boundaries follow the IANA zone rules instead of
 * a fixed UTC offset.
 */
export interface QuietHours {
  /** "HH:MM" local time, inclusive. */
  start: string;
  /** "HH:MM" local time, exclusive (sending resumes at this time). */
  end: string;
  /** Which send steps the window defers. Default "all": the conservative choice. */
  appliesTo?: "all" | "marketing";
}

export const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function minutesOfDay(hhmm: string): number {
  const m = HHMM.exec(hhmm);
  if (!m) throw new Error("Invalid HH:MM");
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  return f;
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
}

export function localParts(at: Date, tz: string): LocalParts {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(at)) if (part.type !== "literal") p[part.type] = Number(part.value);
  return { year: p.year!, month: p.month!, day: p.day!, hour: p.hour! % 24, minute: p.minute! };
}

/** Offset (ms) of `tz` from UTC at instant `at`: local wall clock minus UTC. */
function offsetMs(at: Date, tz: string): number {
  const l = localParts(at, tz);
  const asUtc = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute);
  const trimmed = Math.floor(at.getTime() / 60_000) * 60_000;
  return asUtc - trimmed;
}

/** The instant whose wall clock in `tz` reads y-m-d hh:mm (first match; shifts forward across a DST gap). */
function instantForLocal(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(new Date(guess), tz);
  t = guess - offsetMs(new Date(t), tz);
  return new Date(t);
}

export function isQuiet(at: Date, tz: string, q: QuietHours): boolean {
  const l = localParts(at, tz);
  const now = l.hour * 60 + l.minute;
  const s = minutesOfDay(q.start);
  const e = minutesOfDay(q.end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

/**
 * The earliest instant at or after `at` that is NOT inside quiet hours. Returns `at` itself when the
 * time is already allowed.
 */
export function nextAllowedTime(at: Date, tz: string, q: QuietHours): Date {
  if (!isQuiet(at, tz, q)) return at;
  const l = localParts(at, tz);
  const now = l.hour * 60 + l.minute;
  const s = minutesOfDay(q.start);
  const e = minutesOfDay(q.end);
  const wraps = s > e;
  // The window closes on the next local day when it wraps midnight and we are in its evening part.
  const dayShift = wraps && now >= s ? 1 : 0;
  const base = new Date(Date.UTC(l.year, l.month - 1, l.day + dayShift));
  let candidate = instantForLocal(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), Math.floor(e / 60), e % 60, tz);
  // Safety for DST gaps/overlaps: never return an instant that is still quiet.
  for (let i = 0; i < 6 && isQuiet(candidate, tz, q); i++) candidate = new Date(candidate.getTime() + 30 * 60_000);
  if (candidate.getTime() <= at.getTime()) candidate = new Date(at.getTime() + 60_000);
  return candidate;
}
