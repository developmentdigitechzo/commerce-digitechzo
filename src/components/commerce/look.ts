import { hueClass, type Hue } from "@/lib/page-look";

const HUES: Hue[] = ["coral", "marigold", "violet", "green", "pink", "sky", "teal"];

/** Small stable number from a text, so the same product or person always gets the same colour and shape. */
export function seedOf(text: string): number {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h;
}

/** Decorative colour of a product, category or person. Never carries status. */
export const hueFor = (text: string) => hueClass[HUES[seedOf(text.trim().toLowerCase()) % HUES.length]!];
