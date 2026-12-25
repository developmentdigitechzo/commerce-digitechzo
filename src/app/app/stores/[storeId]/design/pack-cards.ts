import type { DesignPack, PackTokens } from "@/lib/design/types";

export interface PackCard {
  id: string;
  name: string;
  description: string;
  tokens: PackTokens;
  sections: { key: string; variant: string }[];
  sectionCount: number;
  displayFont: string;
}

export function toPackCards(packs: DesignPack[]): PackCard[] {
  return packs.map((p) => {
    const pal = p.palettes.find((x) => x.id === p.defaultPalette)!.tokens;
    return { id: p.id, name: p.name, description: p.description, tokens: pal, sections: p.sections.filter((x) => x.defaultVisible).slice(0, 3).map((x) => ({ key: x.type, variant: x.defaultVariant })), sectionCount: p.sections.length, displayFont: p.typography.display };
  });
}
