/**
 * Colour words merchants use in chat (English, Tamil, Tanglish) -> #rrggbb.
 * A small fixed list on purpose: anything else must be sent as a hex code, never guessed.
 */
export const COLOUR_NAMES: Record<string, string> = {
  red: "#d32f2f",
  maroon: "#800000",
  crimson: "#dc143c",
  pink: "#e91e63",
  rose: "#e11d48",
  magenta: "#c2185b",
  purple: "#6a1b9a",
  violet: "#7c3aed",
  lavender: "#b39ddb",
  indigo: "#3f51b5",
  blue: "#1565c0",
  navy: "#0b1b33",
  "navy blue": "#0b1b33",
  "sky blue": "#03a9f4",
  teal: "#00796b",
  turquoise: "#1abc9c",
  green: "#2e7d32",
  "dark green": "#1b5e20",
  olive: "#808000",
  lime: "#8bc34a",
  yellow: "#fbc02d",
  mustard: "#d4a017",
  gold: "#c9a227",
  orange: "#ef6c00",
  peach: "#ffb07c",
  coral: "#ff6f61",
  brown: "#6d4c41",
  beige: "#e8dcc4",
  cream: "#fff8e1",
  white: "#ffffff",
  black: "#000000",
  grey: "#757575",
  gray: "#757575",
  silver: "#bdbdbd",
  // Tamil
  "சிவப்பு": "#d32f2f",
  "மெரூன்": "#800000",
  "அரக்கு": "#800000",
  "இளஞ்சிவப்பு": "#e91e63",
  "பிங்க்": "#e91e63",
  "ஊதா": "#6a1b9a",
  "நீலம்": "#1565c0",
  "நீல": "#1565c0",
  "பச்சை": "#2e7d32",
  "மஞ்சள்": "#fbc02d",
  "தங்கம்": "#c9a227",
  "ஆரஞ்சு": "#ef6c00",
  "பழுப்பு": "#6d4c41",
  "வெள்ளை": "#ffffff",
  "கருப்பு": "#000000",
  "கறுப்பு": "#000000",
  "சாம்பல்": "#757575",
  // Tanglish
  sivappu: "#d32f2f",
  sigappu: "#d32f2f",
  segappu: "#d32f2f",
  arakku: "#800000",
  oodha: "#6a1b9a",
  neelam: "#1565c0",
  neela: "#1565c0",
  pachai: "#2e7d32",
  pacha: "#2e7d32",
  manjal: "#fbc02d",
  thangam: "#c9a227",
  vellai: "#ffffff",
  karuppu: "#000000",
  saambal: "#757575",
};

const HEX6 = /^#?([0-9a-f]{6})$/i;
const HEX3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/** "#A1B2C3", "a1b2c3", "#abc", "maroon", "சிவப்பு" -> "#a1b2c3" | null. */
export function colourToHex(input: string): string | null {
  const t = input.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const m6 = HEX6.exec(t);
  if (m6) return `#${m6[1]!.toLowerCase()}`;
  const m3 = HEX3.exec(t);
  if (m3 && t.startsWith("#")) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toLowerCase();
  return COLOUR_NAMES[t] ?? COLOUR_NAMES[t.replace(/ (colou?r|niram|kalar)$/, "")] ?? null;
}

/** Names sorted longest first so "navy blue" wins over "blue" when scanning a sentence. */
export const COLOUR_WORDS = Object.keys(COLOUR_NAMES).sort((a, b) => b.length - a.length);
