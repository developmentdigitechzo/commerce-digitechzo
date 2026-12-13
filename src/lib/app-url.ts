/**
 * Public base URL of this deployment (APP_URL), read on the server and passed to client
 * components as a prop. Returns "" when unset so callers can fall back to the browser origin.
 */
export function getAppUrl(): string {
  return (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
}
