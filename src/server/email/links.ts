/** Public base URL used in email links. APP_URL in production (validated at start-up); localhost otherwise. */
export function appBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.APP_URL?.trim().replace(/\/+$/, "");
  return raw || "http://localhost:3000";
}
