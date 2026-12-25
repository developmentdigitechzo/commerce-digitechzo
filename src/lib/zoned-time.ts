/**
 * Wall-clock <-> instant conversion for a named time zone, without a date library.
 * Used for coupon start/end times, which merchants enter in their store's time zone.
 */
function wallParts(d: Date, timeZone: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(d)) if (part.type !== "literal") p[part.type] = Number(part.value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/** "2026-12-20T10:30" read as local time in `timeZone` -> the instant. Null for anything malformed or an unknown zone. */
export function zonedLocalToUtc(local: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? "0")];
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  try {
    // Two passes settle the offset across a daylight-saving change.
    let guess = wall - (wallParts(new Date(wall), timeZone) - wall);
    guess = wall - (wallParts(new Date(guess), timeZone) - guess);
    return new Date(guess);
  } catch {
    return null;
  }
}

/** The instant as "YYYY-MM-DDTHH:mm" in `timeZone` (the value format of a datetime-local input). */
export function utcToZonedLocal(d: Date, timeZone: string): string {
  try {
    return new Date(wallParts(d, timeZone)).toISOString().slice(0, 16);
  } catch {
    return d.toISOString().slice(0, 16);
  }
}
