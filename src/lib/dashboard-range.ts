/**
 * Dashboard date ranges and day buckets (pure, no database).
 *
 * RULE (documented in docs/ARCHITECTURE.md "Dashboard time rule"): a "day" is a calendar day in the
 * STORE'S time zone (stores.timezone; UTC if it is missing or invalid). "Today" runs from the store's
 * local midnight until now. A 7/30/90 day range is today plus the previous N-1 whole local days, so the
 * newest bucket is a partial day and is labelled as such. Windows are half-open instants
 * [start of the oldest local day, start of tomorrow local) so no order is ever counted twice or lost on a
 * DST change (a 23 or 25 hour day is still one bucket). If a zone has no local midnight on a day (rare DST
 * gap), the first valid instant of that day is used.
 */

export const RANGE_OPTIONS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];
export const DEFAULT_RANGE: RangeDays = 7;

export function parseRange(value: string | string[] | undefined | null): RangeDays {
  const v = Array.isArray(value) ? value[0] : value;
  const n = Number(v);
  return (RANGE_OPTIONS as readonly number[]).includes(n) ? (n as RangeDays) : DEFAULT_RANGE;
}

/** Returns the zone if Intl knows it, otherwise "UTC". */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function parts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(d)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** 'YYYY-MM-DD' of the instant in the given zone. */
export function localDayKey(d: Date, tz: string): string {
  const p = parts(d, safeTimeZone(tz));
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Calendar arithmetic on day keys (zone independent). */
export function addDays(dayKey: string, n: number): string {
  const [y, m, d] = dayKey.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Offset (ms) of the zone at an instant: local wall clock read as UTC minus the instant. */
function offsetMs(instant: Date, tz: string): number {
  const p = parts(instant, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant at which local day `dayKey` begins in `tz`. */
export function zonedDayStartUtc(dayKey: string, tz: string): Date {
  const zone = safeTimeZone(tz);
  const [y, m, d] = dayKey.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, 0, 0);
  let t = wall - offsetMs(new Date(wall), zone);
  t = wall - offsetMs(new Date(t), zone);
  // In a DST gap the computed instant can land on the previous local day: step forward to the first instant of this day.
  for (let i = 0; i < 3 && localDayKey(new Date(t), zone) < dayKey; i += 1) t += 3_600_000;
  return new Date(t);
}

export interface DayWindow {
  timeZone: string;
  /** Oldest to newest local day keys; the last one is today. */
  days: string[];
  today: string;
  startUtc: Date;
  /** Exclusive: start of tomorrow in the zone. */
  endUtc: Date;
}

export function dayWindow(now: Date, tz: string | null | undefined, days: number): DayWindow {
  const zone = safeTimeZone(tz);
  const n = Math.min(Math.max(Math.trunc(days) || 1, 1), 366);
  const today = localDayKey(now, zone);
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i -= 1) keys.push(addDays(today, -i));
  return {
    timeZone: zone,
    days: keys,
    today,
    startUtc: zonedDayStartUtc(keys[0]!, zone),
    endUtc: zonedDayStartUtc(addDays(today, 1), zone),
  };
}

export interface Bucket {
  day: string;
  currency: string;
  orders: number;
  valueMinor: number;
  paidMinor: number;
}

export interface CurrencyTotals {
  currency: string;
  orders: number;
  valueMinor: number;
  paidMinor: number;
  /** Order value divided by the orders it covers, rounded to whole minor units; null with no orders. */
  averageOrderMinor: number | null;
}

/** Sums buckets whose day is in [fromDay, toDay], one row per currency. Currencies are never added together. */
export function totalsByCurrency(buckets: Bucket[], fromDay: string, toDay: string): CurrencyTotals[] {
  const map = new Map<string, { orders: number; value: number; paid: number }>();
  for (const b of buckets) {
    if (b.day < fromDay || b.day > toDay) continue;
    const cur = map.get(b.currency) ?? { orders: 0, value: 0, paid: 0 };
    cur.orders += b.orders;
    cur.value += b.valueMinor;
    cur.paid += b.paidMinor;
    map.set(b.currency, cur);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, v]) => ({
      currency,
      orders: v.orders,
      valueMinor: v.value,
      paidMinor: v.paid,
      averageOrderMinor: v.orders > 0 ? Math.round(v.value / v.orders) : null,
    }));
}

/** Orders per local day, zero-filled across the window (a real zero: no order was placed that day). */
export function dailyOrderCounts(buckets: Bucket[], days: string[]): { day: string; orders: number }[] {
  const byDay = new Map<string, number>();
  for (const b of buckets) byDay.set(b.day, (byDay.get(b.day) ?? 0) + b.orders);
  return days.map((day) => ({ day, orders: byDay.get(day) ?? 0 }));
}
