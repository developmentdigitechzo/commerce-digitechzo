/** Shortens text without cutting an emoji in half: a half character cannot be stored and would fail the whole save. */
export const cut = (s: string, max: number): string => s.slice(0, max).replace(/[\ud800-\udbff]$/, "");
