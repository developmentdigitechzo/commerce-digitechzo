import type { DesignPack } from "@/lib/design/types";

export interface PackCard {
  id: string;
  name: string;
  description: string;
  swatches: string[];
  sectionCount: number;
  displayFont: string;
}

export function toPackCards(packs: DesignPack[]): PackCard[] {
  return packs.map((p) => {
    const pal = p.palettes.find((x) => x.id === p.defaultPalette)!.tokens;
    return { id: p.id, name: p.name, description: p.description, swatches: [pal.bg, pal.surface, pal.primary, pal.accent], sectionCount: p.sections.length, displayFont: p.typography.display };
  });
}
