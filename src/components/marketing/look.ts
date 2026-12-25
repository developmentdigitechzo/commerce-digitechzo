import type { IconName } from "@/components/icons";
import type { Hue, SceneName } from "@/lib/page-look";

/** Hue and scene of each public page (same idea as src/lib/page-look.ts for the admin). */
const LOOKS: Record<string, { hue: Hue; scene: SceneName }> = {
  "/features": { hue: "marigold", scene: "products" },
  "/create-store": { hue: "coral", scene: "shop" },
  "/connect-store": { hue: "violet", scene: "connect" },
  "/ai": { hue: "teal", scene: "ai" },
  "/industries": { hue: "pink", scene: "shop" },
  "/industries/apparel": { hue: "coral", scene: "products" },
  "/operations": { hue: "marigold", scene: "count" },
  "/developers": { hue: "sky", scene: "connect" },
  "/security": { hue: "green", scene: "settings" },
  "/about": { hue: "violet", scene: "customers" },
  "/contact": { hue: "pink", scene: "customers" },
  "/roadmap": { hue: "sky", scene: "delivery" },
  "/legal/privacy": { hue: "sky", scene: "writing" },
  "/legal/terms": { hue: "sky", scene: "writing" },
};
export const marketingLook = (path: string) => LOOKS[path] ?? ({ hue: "teal", scene: "shop" } as const);

/** Tiles in a grid take turns; the order avoids two warm neighbours. */
export const TILE_HUES = ["hue-coral", "hue-sky", "hue-marigold", "hue-violet", "hue-green", "hue-pink"] as const;
export const tileHue = (i: number) => TILE_HUES[i % TILE_HUES.length]!;

export const sceneForIcon: Partial<Record<IconName, SceneName>> = {
  orders: "orders",
  cart: "orders",
  products: "products",
  inventory: "count",
  checklist: "count",
  customers: "customers",
  audience: "customers",
  team: "customers",
  shipping: "delivery",
  automations: "delivery",
  analytics: "money",
  billing: "money",
  ai: "ai",
  integrations: "connect",
  webhook: "connect",
  settings: "settings",
  docs: "writing",
  page: "writing",
  globe: "globe",
  search: "globe",
  storefront: "shop",
  stores: "shop",
};

/** Bento widths on a 6-column grid (desktop), so no grid is a wall of equal cards. */
const PATTERN: Record<number, number[]> = { 2: [3, 3], 3: [2, 2, 2], 4: [4, 2, 2, 4], 5: [3, 3, 2, 2, 2], 6: [4, 2, 2, 4, 3, 3], 7: [3, 3, 2, 2, 2, 3, 3], 8: [4, 2, 2, 4, 4, 2, 2, 4] };
const SPAN: Record<number, string> = { 2: "lg:col-span-2", 3: "lg:col-span-3", 4: "lg:col-span-4", 6: "lg:col-span-6" };
export function bento(count: number, i: number): { span: string; wide: boolean } {
  const w = PATTERN[count]?.[i] ?? 2;
  return { span: SPAN[w]!, wide: w >= 3 };
}
