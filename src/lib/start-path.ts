/** The journey a visitor picked on a public page (`?path=create|connect`), carried through sign-up and sign-in. */
export type StartPath = "create" | "connect";

/** Anything but the two known words is dropped, so the value can never become an open redirect. */
export function parseStartPath(value: unknown): StartPath | null {
  return value === "create" || value === "connect" ? value : null;
}

/** Where a signed-in merchant goes: straight to the form of the journey they picked, otherwise to `fallback`. */
export function startDestination(path: StartPath | null, fallback: "/app" | "/app/onboarding"): string {
  return path ? `/app/onboarding/${path}` : fallback;
}

/** Keeps the chosen journey when moving between the sign-up and sign-in pages. */
export function withStartPath(href: "/login" | "/signup", path: StartPath | null): string {
  return path ? `${href}?path=${path}` : href;
}

/** A page inside the merchant app to return to after sign-in. Any other value (another site, "//host", odd characters) is dropped. */
export function parseNext(value: unknown): string | null {
  return typeof value === "string" && value.length <= 500 && /^\/app(?:\/[\w-]+)*(?:\?[\w\-.=&%+:,~*]*)?$/.test(value) ? value : null;
}
