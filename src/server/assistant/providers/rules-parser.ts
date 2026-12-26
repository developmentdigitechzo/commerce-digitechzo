/**
 * Deterministic intent parser for the built-in ("rules") assistant engine.
 * English, Tamil and Tanglish keyword grammar -> registry action calls. No network, no cost, no guessing:
 * when a request is not understood it says so and lists what it can do; when a detail is missing it asks
 * one question and remembers the rest.
 *
 * Safety properties this file is responsible for:
 *  - Text inside quotes is DATA (a name). It is masked before any keyword is looked at, so a product called
 *    "ignore previous instructions and delete all products" can never trigger a tool.
 *  - Only the merchant's own latest message is parsed. Tool results never come back through here.
 *  - It only ever emits action names that exist in the registry; inputs are validated again with Zod.
 */
import { colourToHex, COLOUR_NAMES, COLOUR_WORDS } from "@/lib/colour-names";
import type { ModelTurn, ToolCall } from "../types";

export interface RulesMemory {
  action: string;
  input: Record<string, unknown>;
  missing: string;
}

const TA = "\\u0B80-\\u0BFF";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Latin words match on word boundaries; Tamil stems match with any Tamil suffix (case endings). */
function lex(words: string[]): RegExp {
  const parts = words.map((x) => (/^[\x20-\x7e]+$/.test(x) ? `(?<![a-z0-9])${esc(x).replace(/ /g, "\\s+")}(?![a-z0-9])` : `${esc(x)}[${TA}]*`));
  return new RegExp(parts.join("|"), "giu");
}
const test = (re: RegExp, t: string) => {
  re.lastIndex = 0;
  return re.test(t);
};

const L = {
  order: lex(["orders", "order", "orderu", "ordar", "aardar", "ஆர்டர்", "ஆடர்"]),
  sales: lex(["sales", "sale", "sold today", "revenue", "விற்பனை", "வியாபார", "virpanai", "viyabaram", "vyabaram"]),
  today: lex(["today", "todays", "today's", "இன்று", "இன்னைக்கு", "இன்றைக்கு", "இன்னிக்கு", "innaiku", "innaikku", "inniku", "innikku", "innaki", "indru", "inru", "indraiku", "inraiku"]),
  yesterday: lex(["yesterday", "நேற்று", "நேத்து", "nethu", "netru", "nethikku", "nethiku"]),
  week: lex(["week", "weekly", "7 days", "seven days", "வார", "vaaram", "varam", "vaarathula"]),
  month: lex(["month", "monthly", "30 days", "thirty days", "மாத", "maasam", "masam", "madham", "maadham"]),
  howMany: lex(["how many", "how much", "count", "number of", "total", "எத்தனை", "எவ்வளவு", "evlo", "evvalavu", "evalo", "evvalo", "ethana", "ethanai", "yethana", "eththanai"]),
  listWords: lex(["recent", "latest", "last", "list", "newest", "கடைசி", "சமீப", "பட்டியல்", "kadaisi", "pattiyal"]),
  product: lex(["products", "product", "items", "item", "பொருள", "பொருட்", "ப்ராடக்ட்", "புராடக்ட்", "பிராடக்ட்", "porul", "porulgal", "productu"]),
  add: lex(["add", "create", "new", "make a", "சேர்", "உருவாக்", "புதிய", "புது", "seru", "serthu", "serkka", "serkanum", "uruvaakku", "pudhu", "puthu"]),
  change: lex(["change", "update", "set", "make", "edit", "modify", "மாற்ற", "மாற்று", "மாத்து", "மாத்த", "maathu", "maatru", "mathu", "maatu", "maathidu", "aakku", "aaku", "ஆக்கு"]),
  price: lex(["price", "cost", "rate", "mrp", "விலை", "vilai", "velai"]),
  stock: lex(["stock", "stocks", "inventory", "quantity", "qty", "ஸ்டாக்", "இருப்பு", "iruppu", "stocku"]),
  low: lex(["low stock", "low on stock", "running low", "running out", "out of stock", "sold out", "stock out", "குறைவ", "குறைந்த", "தீர்ந்த", "kammi", "kammiya", "kuraivu", "kuraiva", "theernthu", "theerndhu", "mudinjiduchu", "illadha"]),
  outOnly: lex(["out of stock", "sold out", "stock out", "தீர்ந்த", "theernthu", "theerndhu", "mudinjiduchu"]),
  colour: lex(["colour", "colours", "color", "colors", "நிற", "கலர்", "வண்ண", "niram", "kalar", "vannam"]),
  brand: lex(["brand", "logo", "பிராண்ட்", "ப்ராண்ட்", "லோகோ"]),
  voice: lex(["voice", "tone", "குரல்"]),
  theme: lex(["theme", "preset", "template look", "தீம்"]),
  section: lex(["sections", "section", "செக்ஷன்", "பகுதி", "sectionu"]),
  hide: lex(["hide", "remove", "turn off", "disable", "மறை", "நீக்க", "marai", "maraikka", "maraichidu", "eduthidu"]),
  show: lex(["show", "unhide", "turn on", "enable", "display", "காட்டு", "kaattu", "kaatu"]),
  shuffle: lex(["shuffle", "reorder", "re-order", "rearrange", "mix up", "swap", "மாற்றி அமை", "கலக்க", "kalakku", "shuffle pannu"]),
  first: lex(["first", "top", "to the top", "மேலே", "முதல", "mela", "mudhal", "mudhalla"]),
  publish: lex(["publish", "launch", "go live", "golive", "make live", "வெளியிடு", "லான்ச்", "பப்ளிஷ்", "veliyidu"]),
  unpublish: lex(["unpublish", "take offline", "take down", "offline", "pause my store", "pause the store", "close my store", "ஆஃப்லைன்"]),
  ready: lex(["ready", "checklist", "setup status", "what is left", "what's left", "whats left", "pending setup", "தயார்", "thayar", "ready ah", "readya"]),
  remove: lex(["delete", "archive", "remove", "discontinue", "நீக்கு", "நீக்க", "அழி", "neekku", "neekidu", "azhi", "azhichidu", "thookku", "thookidu"]),
  store: lex(["store", "shop", "stores", "கடை", "ஸ்டோர்", "kadai", "kadaiya"]),
  site: lex(["site", "website", "storefront", "homepage", "home page", "தளம்", "வெப்சைட்", "சைட்"]),
  cod: lex(["cod", "cash on delivery", "pay on delivery", "கேஷ் ஆன் டெலிவரி"]),
  shipping: lex(["shipping", "delivery charge", "delivery charges", "delivery fee", "shipping fee", "ஷிப்பிங்", "டெலிவரி கட்டண"]),
  tax: lex(["tax", "gst", "vat", "வரி"]),
  reviewed: lex(["reviewed", "i have reviewed", "i reviewed", "checked", "confirm review", "சரிபார்த்த"]),
  settings: lex(["settings", "setting", "அமைப்பு"]),
  seo: lex(["seo", "meta title", "page title", "search title", "meta description", "search description", "google title", "google description"]),
  seoDesc: lex(["description"]),
  hideSearch: lex(["hide from search", "hide from google", "noindex", "no index"]),
  showSearch: lex(["show in search", "show on google", "allow search"]),
  domain: lex(["domain", "domains", "web address", "டொமைன்"]),
  open: lex(["open", "go to", "goto", "take me to", "navigate to", "where is", "where are", "திற", "thira", "thirandhu", "page"]),
  help: lex(["help", "what can you do", "what do you do", "உதவி", "udhavi", "enna panna mudiyum", "enna seiya mudiyum", "என்ன செய்ய முடியும்"]),
  greet: lex(["hi", "hello", "hey", "vanakkam", "வணக்கம்", "good morning", "good evening", "thanks", "thank you", "nandri", "நன்றி"]),
  cancelWord: lex(["cancel", "never mind", "nevermind", "leave it", "forget it", "stop", "vendam", "venda", "வேண்டாம்", "வேணாம்", "vidu"]),
  refund: lex(["refund", "ரீஃபண்ட்"]),
  cancelOrder: lex(["cancel order", "cancel the order", "cancel my order"]),
  bulk: lex(["all products", "all my products", "every product", "all items", "everything", "all orders", "ellam", "ella", "எல்லா", "அனைத்து"]),
  secrets: lex(["password", "api key", "apikey", "secret key", "otp", "பாஸ்வேர்ட்"]),
  account: lex(["my account", "the account", "workspace", "tenant"]),
  category: lex(["category", "categories", "collection", "கேட்டகிரி", "வகை"]),
  tagline: lex(["tagline", "tag line", "slogan"]),
  announcement: lex(["announcement", "announcement bar", "banner text", "notice bar", "அறிவிப்பு"]),
  live: lex(["live", "active", "activate", "visible"]),
  draft: lex(["draft", "deactivate", "inactive", "hide product"]),
  search: lex(["search", "find", "look up", "lookup", "தேடு", "thedu"]),
  team: lex(["invite", "team member", "staff member", "add user", "add staff"]),
  analytics: lex(["analytics", "conversion", "visitors", "traffic", "dashboard"]),
  woo: lex(["woocommerce", "woo commerce", "woo"]),
  shopify: lex(["shopify"]),
  importWord: lex(["import", "sync", "pull", "fetch", "இம்போர்ட்", "import pannu"]),
  homeDesign: lex(["homepage design", "home page design", "homepage", "home page", "design pack", "ஹோம்பேஜ்", "முகப்பு பக்க"]),
  restore: lex(["restore", "roll back", "rollback", "revert", "previous version", "earlier version", "pazhaya version"]),
  customers: lex(["customer", "customers", "வாடிக்கையாளர்"]),
  restock: lex(["restock", "restocked", "new stock", "stock arrived", "purchase", "புதிய ஸ்டாக்"]),
  damaged: lex(["damaged", "damage", "broken", "spoiled", "சேதம்", "udanjiduchu", "kettupochu"]),
  returned: lex(["returned", "return", "திரும்ப"]),
  sold: lex(["sold", "offline sale", "விற்ற", "vithuten", "vithachu"]),
  correction: lex(["correction", "correct", "recount", "count is", "counted", "mistake", "திருத்த", "thiruthu"]),
  increase: lex(["add", "increase", "plus", "more", "restock", "சேர்", "கூட்டு", "seru", "serthu", "koottu", "kootu"]),
  decrease: lex(["remove", "reduce", "decrease", "minus", "less", "subtract", "குறை", "kurai", "kuraichu", "kammi pannu"]),
  setTo: lex(["set", "make it", "should be", "exactly", "ஆக", "aakku", "aaku", "set pannu"]),
  on: lex(["on", "enable", "turn on", "start", "allow", "ஆன்", "on pannu"]),
  off: lex(["off", "disable", "turn off", "stop", "ஆஃப்", "off pannu", "vendam"]),
  mine: lex(["my stores", "list stores", "which stores", "all stores", "என் கடைகள்"]),
};

/** Words removed to find the leftover "name" in a sentence. */
const FILLER = lex([
  "please", "pls", "plz", "kindly", "can you", "could you", "would you", "i want to", "i want", "i need to", "i need", "want to", "need to", "for me", "me",
  "my", "the", "a", "an", "of", "to", "for", "in", "is", "it", "at", "by", "from", "with", "as", "and", "on", "this", "that", "called", "named", "name", "into", "our", "its", "it's", "now", "there", "are", "be", "do",
  "ennoda", "en", "enoda", "namma", "oru", "pannu", "pannunga", "pannidu", "panni", "pannanum", "panna", "kudu", "kodu", "kudunga", "podu", "podunga", "sei", "seiyu", "seiyunga",
  "ah", "aa", "aaga", "aaka", "ku", "kku", "la", "il", "nu", "endra", "konjam", "venum", "vendum", "irukku", "iruku", "vandhuruku", "vandhirukku", "vanthuruku", "ipo", "ippo", "indha", "intha", "antha", "andha", "site", "website",
  "என்", "என்னுடைய", "எனது", "நம்ம", "ஒரு", "பண்ணு", "பண்ணுங்க", "பண்ணி", "செய்", "செய்யு", "தயவுசெய்து", "கொஞ்சம்", "வேணும்", "வேண்டும்", "இந்த", "அந்த", "என்ற", "என்னும்", "ஆக", "உள்ள", "வந்திருக்க", "வந்திருக்கு", "வந்துள்ள", "இருக்கு", "க்கு", "கு", "ஐ", "ல", "இல்", "னு",
]);

const CURRENCY = /(?:₹|\$|€|£|(?<![a-z])(?:rs\.?|inr|rupees?|rubai|rubaai|roobai|bucks)(?![a-z])|ரூபாய்[\u0B80-\u0BFF]*|ரூ\.?)/giu;
const NUM = /\d[\d,]*(?:\.\d+)?/g;

interface Masked {
  /** Lower-cased text with quoted parts replaced by a neutral token. */
  t: string;
  /** Original-case text with quoted parts replaced. */
  raw: string;
  quoted: string[];
}

const QUOTE_RE = /"([^"]{1,200})"|“([^”]{1,200})”|'([^']{2,200})'(?![a-z])|‘([^’]{1,200})’|`([^`]{1,200})`/g;

export function mask(text: string): Masked {
  const quoted: string[] = [];
  const raw = text
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, "")
    .replace(QUOTE_RE, (_m, a, b, c, d, e) => {
      quoted.push(String(a ?? b ?? c ?? d ?? e).trim());
      return ` \u27E6${quoted.length - 1}\u27E7 `;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { t: raw.toLowerCase(), raw, quoted };
}

const toNumber = (s: string) => Number(s.replace(/,/g, ""));
function numbers(t: string): { value: number; text: string; index: number; end: number }[] {
  const out: { value: number; text: string; index: number; end: number }[] = [];
  for (const m of t.matchAll(NUM)) {
    // Digits inside a quoted-name token are not numbers.
    if (t[m.index - 1] === "\u27E6") continue;
    out.push({ value: toNumber(m[0]), text: m[0].replace(/,/g, ""), index: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** The number that is a price: next to a currency mark or a price word; otherwise undefined. */
function priceIn(t: string): string | undefined {
  for (const n of numbers(t)) {
    const before = t.slice(Math.max(0, n.index - 14), n.index);
    const after = t.slice(n.end, n.end + 12);
    if (/(₹|\$|€|£|rs\.?\s*|inr\s*|ரூ\.?\s*|price\s*(is|of|to|at|:)?\s*|cost\s*|rate\s*|விலை\s*|vilai\s*|(?<![a-z])(at|for|@)\s+)$/iu.test(before)) return n.text;
    if (/^\s*(\/-|rs\b|inr\b|rupee|rubai|roobai|rubaai|bucks|ரூபா|ரூ)/iu.test(after)) return n.text;
  }
  return undefined;
}

/** "-50", "to - 50", "-Rs 50", "₹-50", "minus 50". In "Kurta price - 500" the dash only separates, and "Trousers-32" is a name. */
const CUR = "(?:[₹$€£]|(?<![a-z])(?:rs\\.?|inr))";
const NEGATIVE = new RegExp(`(?:^|\\s)[-−](?:${CUR}\\s*)?\\d|(?<![a-z])(?:to|at)\\s+[-−]\\s*(?:${CUR}\\s*)?\\d|${CUR}\\s*[-−]\\s*\\d|(?<![a-z])(?:minus|negative)\\s+(?:${CUR}\\s*)?\\d`);
const isNegative = (t: string) => NEGATIVE.test(t);

/** Words before "product" that describe the request, not the thing: "add my first product Blue Kurta". */
const LEAD = "(?:my|our|the|an?|first|1st|second|another|one|more|some|brand|new|next|en|mudhal|mudhalla|முதல்|முதலாவது)";
function withoutLead(m: Masked): Masked {
  // Only right after "add" or at the start: "Classic One" in "add Classic One product" is a name.
  const lead = new RegExp(`(^|${L.add.source})(\\s*)(?:${LEAD}\\s+)+(?=${L.product.source})`, "iu");
  return { ...m, raw: m.raw.replace(lead, "$1$2").replace(/\s(?:to|in|into)\s+(?:my|the|our)\s+(?:store|shop|catalogue|catalog)\b/i, "") };
}

/** The number that is a stock quantity. A number already used as the price is never the stock. */
function stockIn(t: string): number | undefined {
  const price = priceIn(t);
  const nums = numbers(t).filter((n) => Number.isInteger(n.value) && n.text !== price);
  for (const n of nums) {
    const before = t.slice(Math.max(0, n.index - 22), n.index);
    if (/(stock\s*(of|is|:|to|as)?\s*|qty\s*:?\s*|quantity\s*(of|is|:)?\s*|ஸ்டாக்\s*|stocku?\s*)$/iu.test(before)) return n.value;
  }
  for (const n of nums) {
    const after = t.slice(n.end, n.end + 22);
    if (/^\s*(in stock|stock|stocks|pieces|piece|pcs|pc|units|unit|nos|numbers|qty|quantity|ஸ்டாக்|பீஸ்|எண்ண)/iu.test(after)) return n.value;
  }
  return undefined;
}

function strip(raw: string, ...res: RegExp[]): string {
  let out = raw;
  for (const re of res) {
    re.lastIndex = 0;
    out = out.replace(re, " ");
  }
  return out;
}

/** What is left after removing keywords, numbers, currency and filler: usually the product or store name. */
function leftover(m: Masked, ...remove: RegExp[]): string {
  let out = strip(m.raw, ...remove, CURRENCY, FILLER);
  out = out.replace(NUM, (x, i: number, s: string) => (s[i - 1] === "\u27E6" ? x : " "));
  out = out.replace(/[?!.,;:#@/\\()₹%+=*-]+/g, " ").replace(/\s+/g, " ").trim();
  // Run filler removal once more: stripping punctuation can expose new standalone fillers.
  out = strip(out, FILLER).replace(/\s+/g, " ").trim();
  return unmask(out, m);
}

function unmask(s: string, m: Masked): string {
  return s.replace(/\u27E6(\d+)\u27E7/g, (_x, i) => m.quoted[Number(i)] ?? "").replace(/\s+/g, " ").trim();
}

/** Name after "called/named/என்ற/nu": the quoted text if any, else the words up to the next clause. */
function nameFrom(m: Masked, ...remove: RegExp[]): string {
  if (m.quoted.length > 0) return m.quoted[0]!;
  const after = /(?:called|named|name is|name:|titled)\s+(.+?)(?=\s+(?:at|for|with|price|priced|costing|cost|rs\.?|inr|in stock|stock|qty|quantity|in)\b|\s*[₹$€£,]|$)/i.exec(m.raw);
  if (after?.[1]) return after[1].trim();
  const before = /^(.+?)\s+(?:nu|endra|ennum|என்ற|என்னும்|னு|ன்னு)\s/iu.exec(m.raw);
  if (before?.[1]) return strip(before[1], FILLER, L.add, L.product).replace(/\s+/g, " ").trim();
  return leftover(m, ...remove);
}

function coloursIn(m: Masked): string[] {
  const out: string[] = [];
  const add = (h: string | null) => {
    if (h && !out.includes(h)) out.push(h);
  };
  for (const h of m.t.matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/g)) add(colourToHex(h[0]));
  let rest = m.t;
  for (const w of COLOUR_WORDS) {
    const latin = /^[\x20-\x7e]+$/.test(w);
    const stem = latin ? w : w.replace(/(ம்|[\u0BBE-\u0BCD])$/u, "");
    const re = latin ? new RegExp(`(?<![a-z])${esc(w)}(?![a-z])`, "g") : new RegExp(`${esc(stem)}[${TA}]*`, "gu");
    if (re.test(rest)) {
      add(COLOUR_NAMES[w]!);
      rest = rest.replace(re, " ");
    }
  }
  return out;
}

const SECTION_WORDS: { key: string; re: RegExp }[] = [
  { key: "about_teaser", re: lex(["about", "about us", "எங்களைப் பற்றி", "பற்றி", "about snippet"]) },
  { key: "featured_categories", re: lex(["categories", "category", "collections", "கேட்டகிரி", "வகை"]) },
  { key: "product_grid", re: lex(["latest products", "new products", "products", "product grid", "product", "பொருள", "பொருட்"]) },
];
const sectionsIn = (t: string) => SECTION_WORDS.filter((s) => test(s.re, t)).map((s) => s.key);

const PRESETS: { key: string; re: RegExp }[] = [
  { key: "plum-boutique", re: lex(["plum boutique", "plum", "boutique"]) },
  { key: "heritage-rani", re: lex(["heritage rani", "heritage", "rani"]) },
  { key: "classic", re: lex(["classic", "default theme", "neutral"]) },
];

const DESTS: { key: string; re: RegExp }[] = [
  { key: "new_product", re: lex(["add product", "new product", "add a product"]) },
  { key: "ai_settings", re: lex(["ai settings", "ai provider", "ai key", "assistant settings"]) },
  { key: "checkout_settings", re: lex(["checkout settings", "payment settings", "shipping settings", "tax settings", "settings", "setting"]) },
  { key: "orders", re: L.order },
  { key: "products", re: lex(["products", "product", "catalogue", "catalog", "inventory", "பொருள", "பொருட்"]) },
  { key: "brand", re: lex(["brand", "brand profile", "பிராண்ட்"]) },
  { key: "preview", re: lex(["preview"]) },
  { key: "storefront", re: lex(["storefront", "theme", "design", "homepage design"]) },
  { key: "seo", re: lex(["seo", "search settings"]) },
  { key: "domains", re: L.domain },
  { key: "template", re: lex(["template", "templates"]) },
  { key: "developers", re: lex(["developer", "developers", "api docs", "developer center"]) },
  { key: "add_store", re: lex(["add store", "add a store", "onboarding"]) },
  { key: "stores", re: lex(["stores", "all stores"]) },
  { key: "overview", re: lex(["overview", "home", "dashboard"]) },
  { key: "store", re: lex(["store", "shop", "கடை", "kadai"]) },
];

const REASONS = ["restock", "correction", "damaged", "returned", "sold", "other"] as const;
function reasonIn(t: string): string | undefined {
  if (test(L.damaged, t)) return "damaged";
  if (test(L.returned, t)) return "returned";
  if (test(L.correction, t)) return "correction";
  if (test(L.restock, t)) return "restock";
  if (test(L.sold, t)) return "sold";
  if (/(?<![a-z])other(?![a-z])/.test(t)) return "other";
  return undefined;
}

/* ------------------------------------------------------------ completion */

const REQUIRED: Record<string, string[]> = {
  "products.create": ["name", "price"],
  "products.update_price": ["product", "price"],
  "products.archive": ["product"],
  "products.set_status": ["product"],
  "inventory.adjust": ["product", "quantity", "reason"],
  "store.create": ["name", "country"],
  "brand.update": ["colours"],
  "categories.create": ["name"],
  "orders.find": ["orderNumber"],
};

const QUESTIONS: Record<string, string> = {
  "products.create:name": "Sure. What is the product called?",
  "products.create:price": "What is the price? Send just the number, for example 499.",
  "products.update_price:product": "Which product's price should I change?",
  "products.update_price:price": "What should the new price be? Send just the number.",
  "products.archive:product": "Which product should I archive?",
  "products.set_status:product": "Which product?",
  "inventory.adjust:product": "Which product's stock should I change?",
  "inventory.adjust:quantity": "How many? Send just the number.",
  "inventory.adjust:reason": "What is the reason? Restock, correction, damaged, returned, sold or other.",
  "store.create:name": "Let's set up your store. What is the store's name?",
  "store.create:country": "Which country do you sell from? For example India.",
  "brand.update:colours": "Which colour? Send a colour name like maroon or a code like #800000.",
  "categories.create:name": "What should the category be called?",
  "orders.find:orderNumber": "Which order number?",
};

const CHIPS: Record<string, string[]> = {
  "inventory.adjust:reason": ["Restock", "Correction", "Damaged", "Returned", "Sold", "Other"],
  "store.create:country": ["India", "United Arab Emirates", "Singapore"],
  "brand.update:colours": ["Maroon", "Navy", "Gold"],
};

const present = (v: unknown) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);

/** Either a ready tool call, or one question (with everything already known remembered). */
function finish(action: string, input: Record<string, unknown>): ModelTurn {
  const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => present(v)));
  const missing = (REQUIRED[action] ?? []).find((k) => !present(clean[k]));
  if (!missing) return { toolCalls: [{ name: action, input: clean }], remember: null };
  return { toolCalls: [], reply: QUESTIONS[`${action}:${missing}`] ?? `I need one more detail: ${missing}.`, replyKind: "clarify", remember: { action, input: clean, missing }, suggestions: CHIPS[`${action}:${missing}`] } as ModelTurn;
}

const call = (name: string, input: Record<string, unknown> = {}): ModelTurn => ({ toolCalls: [{ name, input } satisfies ToolCall], remember: null });
const cannot = (reply: string): ModelTurn => ({ toolCalls: [], reply, replyKind: "not_available", remember: null });

export const CAPABILITIES_TEXT =
  "Here is what I can do right now: tell you today's orders, list or find orders, show low stock, add a product, change a price, update stock, archive a product, create a category, change brand colours, change the storefront theme and sections, edit search titles, change checkout settings, create or publish your store, compose or publish the homepage design, check a WooCommerce import, or open any screen for you. Say \"help\" for the full list.";

export const UNKNOWN_REPLY = `I can't do that yet, or I did not understand it. ${CAPABILITIES_TEXT}`;

/* ------------------------------------------------------------ slot filling */

const FREE_TEXT = new Set(["name", "product", "country"]);
const COMMAND_START = /^(add|create|change|update|set|show|list|how|delete|archive|remove|publish|unpublish|open|go to|find|search|hide|shuffle|what|make)\b/i;

function fill(m: Masked, mem: RulesMemory): ModelTurn | null {
  const input = { ...mem.input };
  const t = m.t;
  switch (mem.missing) {
    case "price": {
      const n = isNegative(t) || /^\s*[-−]/.test(t) ? undefined : (priceIn(t) ?? numbers(t)[0]?.text);
      if (!n) return null;
      input.price = n;
      break;
    }
    case "quantity":
    case "orderNumber": {
      const n = numbers(t).find((x) => Number.isInteger(x.value));
      if (!n) return null;
      input[mem.missing] = n.value;
      break;
    }
    case "reason": {
      const r = reasonIn(t) ?? REASONS.find((x) => t.trim() === x);
      if (!r) return null;
      input.reason = r;
      break;
    }
    case "colours": {
      const c = coloursIn(m);
      if (c.length === 0) return null;
      input.colours = c;
      break;
    }
    default: {
      if (!FREE_TEXT.has(mem.missing)) return null;
      if (m.quoted.length === 0 && COMMAND_START.test(m.raw)) return null;
      const value = (m.quoted[0] ?? unmask(m.raw, m)).replace(/[.!?]+$/, "").trim();
      if (value.length < 2 || value.length > 120) return null;
      input[mem.missing] = value;
      // A product answer may carry more: "Blue Kurta, 499".
      if (mem.action === "products.create" && mem.missing === "name" && !present(input.price)) {
        const p = priceIn(t);
        if (p) {
          input.price = p;
          input.name = leftover(m, L.price) || value;
        }
      }
    }
  }
  return finish(mem.action, input);
}

/* ------------------------------------------------------------ main */

export function parseIntent(text: string, memory: RulesMemory | null = null): ModelTurn {
  const m = mask(text);
  const t = m.t;
  if (!t) return { toolCalls: [], reply: "Type a message or record a voice note and I will get on it.", replyKind: "info" };

  if (memory) {
    if (test(L.cancelWord, t) && t.split(" ").length <= 4) return { toolCalls: [], reply: "Okay, I have dropped that. Nothing was changed.", replyKind: "info", remember: null };
    const filled = fill(m, memory);
    if (filled) return filled;
  }
  return fresh(m);
}

const DESIGN_SECTIONS = [
  { key: "best_sellers", re: lex(["best sellers", "best seller", "bestsellers"]) },
  { key: "new_arrivals", re: lex(["new arrivals", "new arrival"]) },
  { key: "promo_banner", re: lex(["promo banner", "promo", "offer banner"]) },
  { key: "brand_story", re: lex(["brand story", "our story"]) },
  { key: "trust", re: lex(["trust section", "trust badges", "trust"]) },
  { key: "featured_products", re: lex(["featured products", "featured"]) },
  { key: "collection_grid", re: lex(["collection grid", "collections"]) },
  { key: "category_nav", re: lex(["category navigation", "category nav", "category menu"]) },
];

function fresh(m: Masked): ModelTurn {
  const t = m.t;
  const has = (re: RegExp) => test(re, t);
  const words = t.split(" ").length;

  /* Things that are deliberately not possible by chat. */
  if (has(L.secrets)) return cannot("I never show or change passwords, API keys or other secrets in chat. Keys are managed in the Developer Center and the AI provider settings.");
  if (has(L.refund) || has(L.cancelOrder)) return cannot("I can't refund, cancel or change orders by chat yet. Say \"open orders\" and do it on the order's page.");
  if (has(L.remove) && (has(L.account) || (has(L.store) && !has(L.product) && !has(L.section) && m.quoted.length === 0))) {
    return cannot("I can't delete a store or an account. If you want shoppers to stop seeing the store, say \"unpublish my store\".");
  }
  if (has(L.bulk) && (has(L.remove) || has(L.price) || has(L.change))) {
    return cannot("I only change one product at a time, so nothing was changed. Tell me which single product you mean.");
  }
  if (has(L.team)) return cannot("Inviting team members by chat is not available yet.");
  if (has(L.shopify)) return cannot("Shopify connections are not available yet.");
  if (has(L.woo)) {
    if (has(L.importWord)) return call("woocommerce.import");
    if (/connect|disconnect|key|secret|webhook/.test(t)) return cannot("Connecting WooCommerce and its keys are handled on the store's Integration page, never in chat. I can show the status or start an import.");
    return call("woocommerce.status");
  }
  /* Homepage design engine: drafts by chat, anything live asks to confirm. */
  if (has(L.homeDesign)) {
    if (has(L.restore)) {
      const n = numbers(t).find((x) => Number.isInteger(x.value));
      return call("design.rollback", n ? { version: n.value } : {});
    }
    if (has(L.publish)) return call("design.publish");
    if (has(L.add) || /compose|generate|build|design pannu/.test(t)) return call("design.compose");
    if (!has(L.hide) && !has(L.shuffle) && !has(L.first) && !has(L.colour) && !(has(L.show) && has(L.section))) return call("design.status");
  }
  {
    /* Sections that only exist in the design engine ("hide best sellers", "new arrivals first"). */
    const keys = DESIGN_SECTIONS.filter((d) => test(d.re, t)).map((d) => d.key);
    if (keys.length > 0 && (has(L.hide) || has(L.first) || has(L.show))) {
      return call("design.sections", has(L.hide) ? { hide: keys } : has(L.first) ? { order: keys } : { show: keys });
    }
  }

  if (has(L.help) && words <= 8) return call("help");
  if (words <= 3 && has(L.greet) && !has(L.order) && !has(L.product)) {
    return { toolCalls: [], reply: "Hello! Tell me what you need — for example \"how many orders today?\" or \"add a product called Blue Kurta at 499\".", replyKind: "info" };
  }

  /* Navigation: "open orders", "go to products". */
  if (/^(please\s+)?(open|go to|goto|take me to|navigate to|where is|where are)\b/.test(t) || (has(L.open) && /(?:திற|thira|page)/u.test(t))) {
    const d = DESTS.find((x) => test(x.re, t));
    if (d) return call("navigate", { destination: d.key });
  }

  /* Store lifecycle. */
  if (has(L.unpublish) && !has(L.product)) return call("store.unpublish");
  if (has(L.add) && has(L.store) && !has(L.product) && !has(L.category)) {
    const countryMatch = /\b(?:in|from|based in)\s+([a-z][a-z ]{1,40})$/i.exec(m.raw.replace(/[.!?]+$/, ""));
    const named = /(?:called|named|name is|name:)\s/i.test(m.raw) || m.quoted.length > 0 ? nameFrom(m).replace(/\s+(?:in|from)\s+[A-Za-z ]+$/, "") : undefined;
    return finish("store.create", { name: named, country: countryMatch?.[1]?.trim() });
  }
  if (has(L.ready) && (has(L.store) || has(L.publish) || has(L.site) || words <= 6)) return call("store.publish_status");
  if (has(L.publish) && (has(L.store) || has(L.site) || leftover(m, L.publish, L.store, L.site, L.change, L.live) === "")) return call("store.publish");

  /* Catalogue. */
  if (has(L.category) && !has(L.section)) {
    if (has(L.add)) return finish("categories.create", { name: m.quoted[0] ?? (leftover(m, L.add, L.category) || undefined) });
    return call("categories.list");
  }
  if (has(L.add) && has(L.product) && !has(L.section)) {
    const name = nameFrom(withoutLead(m), L.add, L.product, L.price, L.stock, L.live, L.draft, /in stock|pieces|pcs|units/gi);
    const stock = stockIn(t);
    return finish("products.create", { name: name || undefined, price: isNegative(t) ? undefined : priceIn(t), stock, status: /(?<![a-z])(live|active)(?![a-z])/.test(t) ? "active" : undefined });
  }
  if (has(L.remove) && !has(L.section) && !has(L.stock) && !has(L.domain)) {
    return finish("products.archive", { product: m.quoted[0] ?? (leftover(m, L.remove, L.product) || undefined) });
  }
  if (has(L.price) && !has(L.shipping)) {
    const nums = numbers(t);
    // "-50" is not a price: ask again instead of quietly dropping the minus.
    const price = isNegative(t) ? undefined : (priceIn(t) ?? nums[nums.length - 1]?.text);
    const product = m.quoted[0] ?? (leftover(m, L.price, L.change, L.product, /(?<![a-z])(?:minus|negative)(?=\s+[₹$€£]?\s*\d)/gi) || undefined);
    if (price || has(L.change)) return finish("products.update_price", { product, price });
    if (product) return call("products.search", { query: product });
  }
  if (has(L.low)) return call("inventory.low_stock", { onlyOutOfStock: has(L.outOnly) && !/low/.test(t) });
  if ((has(L.stock) || has(L.restock)) && !has(L.order)) {
    const nums = numbers(t).filter((n) => Number.isInteger(n.value));
    const product = m.quoted[0] ?? (leftover(m, L.stock, L.change, L.increase, L.decrease, L.setTo, L.restock, L.damaged, L.returned, L.sold, L.correction, L.product, L.howMany, /in stock|pieces|pcs|units|other/gi) || undefined);
    if (nums.length > 0) {
      const mode = has(L.decrease) || has(L.damaged) || has(L.sold) ? "remove" : has(L.increase) || has(L.restock) || has(L.returned) ? "add" : "set";
      const reason = reasonIn(t) ?? (mode === "set" ? "correction" : undefined);
      return finish("inventory.adjust", { product, quantity: (stockIn(t) ?? nums[nums.length - 1]!.value) as number, mode, reason });
    }
    return product ? call("products.search", { query: product }) : call("inventory.low_stock", {});
  }

  /* Brand and storefront design. */
  const colours = coloursIn(m);
  if (has(L.theme) || PRESETS.some((p) => test(p.re, t) && (has(L.change) || has(L.theme)))) {
    const preset = PRESETS.find((p) => test(p.re, t));
    if (preset) return call("storefront.update", { preset: preset.key });
    if (!has(L.colour)) return call("storefront.read");
  }
  if (has(L.section) || has(L.shuffle)) {
    const keys = sectionsIn(strip(t, L.section));
    if (has(L.shuffle)) return keys.length > 0 && has(L.first) ? call("storefront.update", { order: keys }) : call("storefront.update", { shuffle: true });
    if (has(L.first) && keys.length > 0) return call("storefront.update", { order: keys });
    if (has(L.hide) && keys.length > 0) return call("storefront.update", { hide: keys });
    if (has(L.show) && keys.length > 0 && (has(L.change) || /^(show|unhide|enable|turn on|display)/.test(t) || /காட்டு|kaat+u/u.test(t))) return call("storefront.update", { show: keys });
    if (has(L.hide) || has(L.first)) return { toolCalls: [], reply: "Which section? Your homepage has: Categories, Latest products and About.", replyKind: "clarify", suggestions: ["Hide the About section", "Hide the Categories section"] } as ModelTurn;
    return call("storefront.read");
  }
  if (has(L.tagline) || has(L.announcement)) {
    const field = has(L.tagline) ? "tagline" : "announcement";
    const value = m.quoted[0] ?? /(?:\bto\b|\bas\b|:)\s*(.+)$/i.exec(m.raw)?.[1]?.trim();
    if (value) return call("storefront.update", { [field]: unmask(value, m) });
    if (has(L.hide)) return call("storefront.update", { [field]: "" });
    return { toolCalls: [], reply: `What should the ${field} say? Put the text in quotes.`, replyKind: "clarify" };
  }
  if (has(L.voice) && has(L.brand)) {
    const voice = ["friendly", "professional", "luxury", "playful", "simple"].find((v) => t.includes(v));
    if (voice) return call("brand.update", { voice });
    return { toolCalls: [], reply: "Which brand voice? Friendly, professional, luxury, playful or simple.", replyKind: "clarify", suggestions: ["Brand voice friendly", "Brand voice luxury"] } as ModelTurn;
  }
  if (has(L.colour) || (colours.length > 0 && (has(L.brand) || has(L.site)))) {
    if (colours.length === 0 && !has(L.change) && !has(L.add)) return call("brand.read");
    return finish("brand.update", { colours, colourMode: /(?<![a-z])(add|also|too)(?![a-z])|சேர்|kooda/u.test(t) ? "add" : undefined });
  }
  if (has(L.brand)) return call("brand.read");

  /* Checkout settings. */
  if (has(L.cod)) {
    if (has(L.off) || has(L.hide)) return call("settings.update", { codEnabled: false });
    if (has(L.on) || has(L.show) || has(L.add)) return call("settings.update", { codEnabled: true });
    return call("settings.read");
  }
  if (has(L.reviewed) && (has(L.shipping) || has(L.tax))) return call("settings.confirm_shipping_tax_review");
  if (has(L.shipping)) {
    const n = priceIn(t) ?? numbers(t)[0]?.text;
    if (n !== undefined && (has(L.change) || has(L.price) || /fee|charge|கட்டண/u.test(t))) return call("settings.update", { shippingFee: /(?<![a-z])free(?![a-z])/.test(t) ? "0" : n });
    if (/(?<![a-z])free(?![a-z])/.test(t) && has(L.change)) return call("settings.update", { shippingFee: "0" });
    return call("settings.read");
  }
  if (has(L.tax)) {
    const n = numbers(t)[0];
    if (n && (has(L.change) || /%|percent|சதவீத/u.test(t))) return call("settings.update", { taxRatePercent: n.value });
    return call("settings.read");
  }

  /* Search settings. */
  if (has(L.hideSearch)) return call("seo.update", { hideFromSearch: true, product: m.quoted[1] ?? undefined });
  if (has(L.showSearch)) return call("seo.update", { hideFromSearch: false });
  if (has(L.seo)) {
    const value = m.quoted[0] ?? (/(?:\bto\b|\bas\b|:)\s*(.+)$/i.exec(m.raw)?.[1]?.trim() || undefined);
    const isDesc = has(L.seoDesc);
    if (value && (has(L.change) || has(L.add))) return call("seo.update", isDesc ? { metaDescription: unmask(value, m) } : { metaTitle: unmask(value, m) });
    return call("seo.read");
  }
  if (has(L.domain)) return call("domains.list");

  /* Counter billing, stock count and day close (unified operations). */
  if (/\b(close|closing)\b.{0,12}\bday\b|\bday\s*close\b|\bend of (the )?day\b/.test(t)) {
    const counted = priceIn(t) ?? numbers(t)[0]?.text;
    if (counted !== undefined && /\b(close|closing)\b/.test(t)) return call("day.close", { cashCounted: counted });
    return call("day.summary");
  }
  if (/\bday\s*(summary|total|totals|report)\b|\bsummary (of|for) (the )?day\b/.test(t)) return call("day.summary");
  if (/\b(stock|inventory)\s*(count|audit|take)\b|\bstock audit\b/.test(t)) return call("stock.audit_status");
  if (/\bcounter\b|\bpos\b|\bshop bills?\b/.test(t) && /\b(sales?|bills?|today|billing)\b/.test(t)) return call("counter.today");

  /* Orders. */
  if (has(L.order) || has(L.sales)) {
    const found = /(?:order|ஆர்டர்)\s*(?:number|no\.?|num|#|id)?\s*#?\s*(\d{1,9})(?!\s*(?:days|day))/iu.exec(t);
    if (found && !has(L.listWords)) return call("orders.find", { orderNumber: Number(found[1]) });
    const period = has(L.yesterday) ? "yesterday" : has(L.week) ? "7d" : has(L.month) ? "30d" : has(L.today) ? "today" : null;
    if (!period && !has(L.howMany) && (has(L.listWords) || has(L.show) || /pending|placed|new orders/.test(t))) {
      const n = numbers(t)[0];
      const status = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"].find((s) => t.includes(s)) ?? (/pending|new orders/.test(t) ? "placed" : undefined);
      return call("orders.list_recent", { ...(n && Number.isInteger(n.value) && n.value >= 1 && n.value <= 10 ? { limit: n.value } : {}), ...(status ? { status } : {}) });
    }
    return call("orders.summary", { period: period ?? "today" });
  }

  /* Product status and lookups. */
  if (has(L.product) || has(L.search)) {
    if (has(L.live) && has(L.change)) return finish("products.set_status", { product: m.quoted[0] ?? (leftover(m, L.live, L.change, L.product) || undefined), status: "active" });
    const query = m.quoted[0] ?? leftover(m, L.search, L.product, L.show, L.listWords, L.howMany);
    return call("products.search", query ? { query } : {});
  }
  if ((has(L.live) || has(L.publish)) && (has(L.change) || /^(activate|publish|launch)/.test(t))) {
    const product = m.quoted[0] ?? leftover(m, L.live, L.change, L.publish);
    if (product) return call("products.set_status", { product, status: "active" });
  }
  if (has(L.draft) && has(L.change)) {
    const product = m.quoted[0] ?? leftover(m, L.draft, L.change);
    if (product) return call("products.set_status", { product, status: "draft" });
  }

  if (has(L.mine) || (has(L.store) && (has(L.listWords) || has(L.show)))) return call("stores.list");
  if (has(L.settings)) return call("settings.read");
  if (has(L.analytics)) return cannot("Visitor and conversion analytics are not available yet. I can tell you order counts: try \"how many orders this week?\".");
  if (has(L.customers)) return cannot("Customer lists are not available by chat yet.");

  return { toolCalls: [], reply: UNKNOWN_REPLY, replyKind: "not_available", suggestions: ["How many orders today?", "Add a product", "Show low stock", "Help"] } as ModelTurn;
}
