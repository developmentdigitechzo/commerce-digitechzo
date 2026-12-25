/** Which hue and scene each admin area owns (DESIGN.md §m). Pure path lookup, shared by the header and navigation. */
export type Hue = "teal" | "coral" | "marigold" | "violet" | "green" | "pink" | "sky";
export type SceneName = "orders" | "products" | "customers" | "money" | "shop" | "delivery" | "ai" | "settings" | "connect" | "writing" | "globe" | "count";

const STORE = "^/app/stores/[^/]+";
const LOOKS: [RegExp, Hue, SceneName][] = [
  [new RegExp(`${STORE}/(orders|returns)`), "coral", "orders"],
  [new RegExp(`${STORE}/counter`), "coral", "money"],
  [new RegExp(`${STORE}/products/studio`), "teal", "ai"],
  [new RegExp(`${STORE}/(products|categories|collections)`), "marigold", "products"],
  [new RegExp(`${STORE}/(stock-audit|inventory)`), "marigold", "count"],
  [new RegExp(`${STORE}/(customers|reviews)`), "violet", "customers"],
  [new RegExp(`${STORE}/(dashboard|reports|day-close)`), "green", "money"],
  [new RegExp(`${STORE}/(discounts|storefront|design|template|brand)`), "pink", "shop"],
  [new RegExp(`${STORE}/shipping`), "sky", "delivery"],
  [new RegExp(`${STORE}/(domains|seo)`), "sky", "globe"],
  [new RegExp(`${STORE}/blog`), "violet", "writing"],
  [new RegExp(`${STORE}/(settings|ai-features)`), "sky", "settings"],
  [new RegExp(`${STORE}/integration`), "violet", "connect"],
  [/^\/app\/stores/, "pink", "shop"],
  [/^\/app\/onboarding/, "coral", "shop"],
  [/^\/app\/(assistant|settings\/ai)/, "teal", "ai"],
  [/^\/app\/usage/, "green", "money"],
  [/^\/app\/team/, "violet", "customers"],
  [/^\/app\/developers/, "sky", "connect"],
  [/^\/app\/settings\/activity/, "sky", "writing"],
  [/^\/app\/settings/, "sky", "settings"],
  [/^\/platform/, "sky", "settings"],
];

export function pageLook(pathname: string): { hue: Hue; scene: SceneName } {
  const hit = LOOKS.find(([re]) => re.test(pathname));
  return hit ? { hue: hit[1], scene: hit[2] } : { hue: "teal", scene: "shop" };
}

/** Static class names so Tailwind and readers can find them. */
export const hueClass: Record<Hue, string> = {
  teal: "hue-teal",
  coral: "hue-coral",
  marigold: "hue-marigold",
  violet: "hue-violet",
  green: "hue-green",
  pink: "hue-pink",
  sky: "hue-sky",
};
