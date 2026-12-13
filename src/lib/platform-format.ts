import type { StatusMeta } from "./status";

/** AI cost is stored in micro-units (1,000,000 = 1 whole unit of its currency). Always shown with its currency code. */
export function formatMicros(currency: string, micros: number): string {
  const whole = micros / 1_000_000;
  const digits = Math.abs(whole) >= 100 ? 2 : Math.abs(whole) >= 1 ? 2 : 4;
  return `${currency} ${whole.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** "3 h 5 min" style for a queue age in seconds. */
export function formatAge(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
  return `${Math.floor(seconds / 86400)} d ${Math.floor((seconds % 86400) / 3600)} h`;
}

export const tenantStatusMeta = {
  active: { label: "Active", tone: "success", icon: "check", hint: "Workspace is in good standing." },
  suspended: { label: "Suspended", tone: "warning", icon: "pause", hint: "Workspace is suspended." },
  closed: { label: "Closed", tone: "neutral", icon: "x", hint: "Workspace is closed." },
} as const satisfies Record<string, StatusMeta>;
