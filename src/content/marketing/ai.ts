import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const ai: MarketingPageContent = {
  meta: {
    path: "/ai",
    title: "Chat Everything",
    description:
      "Run your store by chat or voice, using the AI provider you choose. Chat Everything is in development. Read how confirmations, permissions and privacy are designed.",
  },
  hero: {
    eyebrow: "Chat Everything · In development",
    title: "Run your store the way you would message a colleague.",
    lead: "Type or speak what you need: change a colour, reorder a section, ask how many orders came in today. The assistant does the work and tells you when it is done. This is being built now and is not available yet.",
    visual: "chat",
    note: "In development. Nothing on this page can be used yet unless it is labelled Available or Early version.",
  },
  blocks: [
    {
      kind: "featureGrid",
      eyebrow: "The idea",
      title: "Every part of the admin, reachable in a sentence",
      intro: "The full admin stays in place for people who prefer screens. Chat Everything is a second way in, not a replacement.",
      columns: 3,
      items: [
        { icon: "messages", title: "Chat", body: "Describe a task in your own words and get a plain answer back.", status: CAP.chatAssistant },
        { icon: "ai", title: "Voice", body: "Record a voice note. It is turned into text, then into the same actions as chat.", status: CAP.voiceInput },
        { icon: "settings", title: "Your own AI key", body: "Use the AI provider you prefer with your own key, so you choose the model and control the spend.", status: CAP.ownAiKey },
        { icon: "storefront", title: "Change the storefront", body: "Ask for a new colour or a different section order and preview the result.", status: CAP.chatAssistant },
        { icon: "analytics", title: "Ask about your business", body: "Questions such as orders today are answered from your real records.", status: CAP.chatAssistant },
        { icon: "audience", title: "A shopper assistant", body: "Help for your customers on the storefront.", status: CAP.shopperAssistant },
      ],
    },
    {
      kind: "steps",
      eyebrow: "Safety by design",
      title: "How a request becomes an action",
      intro: "These are the design rules the assistant is being built to. The first three depend on parts of the platform that already exist.",
      tone: "muted",
      items: [
        { title: "You ask", body: "By text or voice. The assistant maps the request to a known action in the platform. It cannot invent actions." },
        { title: "Permissions are checked", body: "The assistant acts with your role. If your role cannot do something on screen, it cannot do it by chat.", status: CAP.teamRoles },
        { title: "You confirm changes", body: "Anything that changes your store is shown first. Nothing is applied until you confirm." },
        { title: "It reports the real result", body: "Done is said only when the change is saved. A failed or queued step is reported as such.", status: CAP.plainStatus },
      ],
    },
    {
      kind: "split",
      eyebrow: "Built today",
      title: "The controls come first.",
      body: "Before any live AI is connected, the platform already has the layer that keeps AI use bounded. It runs with a test provider only.",
      bullets: [
        { text: "Monthly AI limit per business, with no silent overage", status: CAP.aiControls },
        { text: "Secrets and card numbers masked before any AI call", status: CAP.aiControls },
        { text: "Estimated AI cost recorded and shown on the usage screen", status: CAP.usage },
        { text: "Brand profile with approved and prohibited claims", status: CAP.brandProfile },
      ],
      visual: "roles",
    },
    {
      kind: "featureGrid",
      eyebrow: "Privacy",
      title: "What the assistant is designed not to do",
      tone: "muted",
      columns: 3,
      items: [
        { icon: "team", title: "No access across businesses", body: "The assistant works inside your workspace only, under the same separation as the rest of the platform." },
        { icon: "check", title: "No silent changes", body: "Changes to your store need your confirmation, and key actions are recorded in the audit trail." },
        { icon: "info", title: "No secrets in prompts", body: "Keys, passwords and card numbers are masked before text is sent to an AI provider." },
      ],
    },
    {
      kind: "faq",
      title: "Questions about Chat Everything",
      items: [
        { q: "Can I use it today?", a: "No. Chat Everything, voice input and your own AI key are in development. The spending controls and brand profile underneath them exist today." },
        { q: "Which AI providers will work?", a: "The design lets each business use its own key from the provider it chooses. The list of supported providers will be published when the feature is released." },
        { q: "Who pays for AI use?", a: "With your own key, your AI provider bills you directly. The platform records estimated cost so you can see it." },
        { q: "Will the assistant make mistakes?", a: "Any AI can misunderstand a request. That is why changes are shown for confirmation first and can be reviewed afterwards." },
      ],
    },
  ],
};
