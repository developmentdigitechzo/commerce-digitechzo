import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const ai: MarketingPageContent = {
  meta: {
    path: "/ai",
    title: "Chat Everything",
    description:
      "Run your store by chat or voice in English, Tamil or Tanglish. An early version with stated limits. Read how confirmations, permissions, your own AI key and privacy work.",
  },
  hero: {
    eyebrow: "Chat Everything · Early version",
    title: "Run your store the way you would message a colleague.",
    lead: "Type or speak what you need: add a product, reorder a homepage section, ask how many orders came in today. The assistant does the work and tells you when it is done.",
    visual: "chat",
    note: "Early version. A built-in assistant answers without any AI key. A live AI model answers only when an AI key is connected.",
  },
  blocks: [
    {
      kind: "featureGrid",
      eyebrow: "The idea",
      title: "Every part of the admin, reachable in a sentence",
      intro: "The full admin stays in place for people who prefer screens. Chat Everything is a second way in, not a replacement.",
      columns: 3,
      items: [
        { icon: "messages", title: "Chat", body: "Describe a task in your own words and get a plain answer back. English, Tamil and Tanglish are understood.", status: CAP.chatAssistant },
        { icon: "ai", title: "Voice", body: "Speak in English or Tamil. Your browser turns it into text you can edit, then send. It needs a browser that supports speech input.", status: CAP.voiceInput },
        { icon: "settings", title: "Your own AI key", body: "Save a key for Google Gemini, Anthropic or an OpenAI-compatible provider. You choose the model and your provider bills you.", status: CAP.ownAiKey },
        { icon: "storefront", title: "Change the storefront", body: "Ask for a different theme or section order. Homepage design changes stay in a draft until you publish.", status: CAP.chatAssistant },
        { icon: "analytics", title: "Ask about your business", body: "Questions such as orders today are answered from your real records.", status: CAP.chatAssistant },
        { icon: "audience", title: "A shopper assistant", body: "Help for your customers on the storefront.", status: CAP.shopperAssistant },
      ],
    },
    {
      kind: "steps",
      eyebrow: "Safety by design",
      title: "How a request becomes an action",
      intro: "The same rules apply to typed and spoken requests.",
      tone: "muted",
      items: [
        { title: "You ask", body: "By text or voice. The assistant maps the request to a known action in the platform. It cannot invent actions." },
        { title: "Permissions are checked", body: "The assistant acts with your role. If your role cannot do something on screen, it cannot do it by chat.", status: CAP.teamRoles },
        { title: "You confirm the big changes", body: "Prices, checkout settings, publishing and archiving show a confirmation card first. Smaller edits, such as adding a product or correcting stock, run at once and are reported back.", status: CAP.chatAssistant },
        { title: "It reports the real result", body: "Done is said only when the change is saved. A failed or queued step is reported as such.", status: CAP.plainStatus },
      ],
    },
    {
      kind: "split",
      eyebrow: "Built today",
      title: "Limits come with the assistant.",
      body: "Every AI request passes through one layer that masks secrets, records usage and applies limits. The platform has no AI key switched on by default. AI drafts and AI images need your own key.",
      bullets: [
        { text: "Monthly AI limit per business. Chat on your own key is recorded but not counted, because your provider bills you", status: CAP.aiControls },
        { text: "Secrets and card numbers masked before any AI call", status: CAP.aiControls },
        { text: "Estimated AI cost recorded and shown on the usage screen", status: CAP.usage },
        { text: "Brand profile with approved and prohibited claims, used in product and blog drafts", status: CAP.brandProfile },
      ],
      visual: "roles",
    },
    {
      kind: "featureGrid",
      eyebrow: "Privacy",
      title: "What the assistant does not do",
      tone: "muted",
      columns: 3,
      items: [
        { icon: "team", title: "No access across businesses", body: "The assistant works inside your workspace only, under the same separation as the rest of the platform." },
        { icon: "check", title: "No silent changes", body: "Every change is reported in the chat and recorded in the activity log. Publishing and price changes wait for your confirmation." },
        { icon: "info", title: "No secrets in prompts", body: "API keys, passwords and card numbers are masked before text is sent to an AI provider. Order answers use counts and totals, not customer details." },
      ],
    },
    {
      kind: "faq",
      title: "Questions about Chat Everything",
      items: [
        { q: "Can I use it today?", a: "Yes, as an early version. It answers questions about orders and stock, adds products, changes prices, edits brand and search settings, drafts blog posts and publishes. Order changes, pictures, team invitations and bulk edits still need the normal screens." },
        { q: "Which AI providers will work?", a: "Google Gemini, Anthropic and OpenAI-compatible providers. The connection is built and covered by automated tests. It has not yet been confirmed with a live merchant account, so use Test connection after you save a key." },
        { q: "Do I need an AI key?", a: "Not for the built-in assistant. It handles set phrases and common tasks without an AI model. AI wording, AI images and free conversation need a key." },
        { q: "Who pays for AI use?", a: "With your own key, your AI provider bills you directly. The platform records how much you used. It does not know what your provider charged." },
        { q: "Will the assistant make mistakes?", a: "Any assistant can misunderstand a request. That is why prices, publishing and similar changes wait for your confirmation, and every change can be reviewed in the activity log." },
      ],
    },
  ],
};
