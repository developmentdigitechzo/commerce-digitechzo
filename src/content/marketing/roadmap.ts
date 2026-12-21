import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const roadmap: MarketingPageContent = {
  meta: {
    path: "/roadmap",
    title: "Roadmap",
    description:
      "The public roadmap for DigiTechzo Commerce, built from the real state of the product: what is available, what is in development and what is planned. No dates are promised.",
  },
  hero: {
    eyebrow: "Roadmap",
    title: "Where the product is, and where it is going.",
    lead: "This roadmap reflects the actual state of the product. Items move only when they are built and tested. We do not promise dates.",
  },
  blocks: [
    {
      kind: "capabilities",
      eyebrow: "Status",
      title: "Available, in development and planned",
      showLegend: true,
      groups: [
        {
          id: "available",
          icon: "check",
          title: "Available",
          summary: "Built and tested in the product.",
          rows: [
            { name: "Accounts, team roles and merchant separation", detail: "Sign-in, five roles enforced by the server, and data kept apart per business.", status: CAP.accounts },
            { name: "Create a New Store", detail: "Draft store, setup checklist, publish and unpublish.", status: CAP.nativeStore },
            { name: "Catalogue and stock ledger", detail: "Products, variants and a record of every stock movement.", status: CAP.catalogue },
            { name: "Cart, checkout and orders", detail: "Cash on delivery checkout, order steps, cancel and refund record.", status: CAP.orders },
            { name: "Connect a custom website", detail: "Event API, one-time keys, rotation, truthful connection status and an event log.", status: CAP.eventApi },
            { name: "Dashboard and usage", detail: "Real-order numbers and measured usage.", status: CAP.dashboard },
            { name: "Search settings and brand profile", detail: "Page metadata, redirects, sitemap and a versioned brand profile.", status: CAP.searchSettings },
          ],
        },
        {
          id: "early",
          icon: "info",
          title: "Early version",
          summary: "Works today with stated limits.",
          rows: [
            { name: "Industry templates", detail: "Apparel and fashion pilot with preview, apply and rollback. Definitions are not used by product forms yet.", status: CAP.apparelPack },
            { name: "Automation engine", detail: "Rules run against a test outbox. No live messages are sent and nothing runs on a schedule yet.", status: CAP.automationEngine },
            { name: "AI spending controls", detail: "Limits, cost records and masking, with a test provider only.", status: CAP.aiControls },
          ],
        },
        {
          id: "in-development",
          icon: "automations",
          title: "In development",
          summary: "Being built now. Not usable yet.",
          rows: [
            { name: "Chat Everything assistant", detail: "Run the store by chat or voice, with confirmations.", status: CAP.chatAssistant },
            { name: "Your own AI key", detail: "Use the AI provider you choose.", status: CAP.ownAiKey },
            { name: "WooCommerce connector", detail: "Connect a WooCommerce store without migration.", status: CAP.wooCommerce },
            { name: "Storefront design controls", detail: "Section variants, customise, preview and publish.", status: CAP.storefrontDesign },
            { name: "Team invitations, password reset and email verification", detail: "Account recovery and inviting colleagues.", status: CAP.teamInvites },
            { name: "Custom domains (in preparation)", detail: "DNS verification is built. Secure go-live depends on hosting.", status: CAP.customDomains },
          ],
        },
        {
          id: "planned",
          icon: "expand",
          title: "Planned",
          summary: "Not started. Order and scope may change.",
          rows: [
            { name: "Online payments", detail: "Needs a payment provider.", status: CAP.onlinePayments },
            { name: "Live email and messaging", detail: "Needs a messaging provider.", status: CAP.liveMessaging },
            { name: "Product images and media library", detail: "Upload and manage images.", status: CAP.productImages },
            { name: "Apparel size and colour form, and a second industry", detail: "Proves templates are data, not code.", status: CAP.otherIndustries },
            { name: "Coupons, shipping zones, tax fields, returns and exchanges", detail: "Deeper selling tools.", status: CAP.coupons },
            { name: "Point of sale, invoices, stock audit and day closing", detail: "In-store operations on the same records.", status: CAP.pos },
            { name: "Blog, AI drafting and creative studio", detail: "Content drawn from your catalogue and brand.", status: CAP.blogAndCreative },
            { name: "Shopper assistant and customer accounts", detail: "Help and sign-in for your customers.", status: CAP.shopperAssistant },
            { name: "Shopify connector and outbound webhooks", detail: "More ways to connect.", status: CAP.shopify },
            { name: "Tamil and English interface", detail: "The merchant interface in two languages.", status: CAP.tamil },
            { name: "Plans and billing", detail: "Published plans and prices.", status: CAP.plansAndBilling },
          ],
        },
      ],
    },
    {
      kind: "faq",
      title: "About this roadmap",
      tone: "muted",
      items: [
        { q: "Why are there no dates?", a: "A date we are not sure of would be a claim we cannot support. Status changes here when the work is built and tested." },
        { q: "Why do some planned items depend on a provider?", a: "Payments, messaging and hosting need outside services. They are switched on only after a provider is chosen." },
        { q: "Can the plan change?", a: "Yes. Planned items can change in order or scope as we learn from merchants." },
      ],
    },
  ],
};
