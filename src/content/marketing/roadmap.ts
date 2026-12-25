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
            { name: "Accounts, team roles and activity log", detail: "Sign-in, five roles enforced by the server, data kept apart per business, and a record of who did what.", status: CAP.accounts },
            { name: "Create a New Store", detail: "Draft store, setup checklist, publish and unpublish.", status: CAP.nativeStore },
            { name: "Catalogue, photos and stock ledger", detail: "Products with photos, variants and a record of every stock movement.", status: CAP.catalogue },
            { name: "Cart, checkout and orders", detail: "Cash on delivery checkout, order steps, cancel and refund record.", status: CAP.orders },
            { name: "Coupons, delivery zones, tax, invoices and returns", detail: "You enter the rates and send refunds yourself. Exchanges are recorded, and the replacement is a new order.", status: CAP.coupons },
            { name: "Counter billing, stock audit and day closing", detail: "In-store operations on the same order and stock records.", status: CAP.pos },
            { name: "Homepage design and templates", detail: "Design packs with preview, publish and restore, and industry templates you can roll back.", status: CAP.storefrontDesign },
            { name: "Blog and Product Studio", detail: "Publish posts, and turn one photo into several cleaned-up pictures.", status: CAP.blog },
            { name: "Connect a custom website", detail: "Event API, one-time keys, rotation, truthful connection status and an event log.", status: CAP.eventApi },
            { name: "Dashboard, reports and usage", detail: "Real-order numbers, reports with CSV download, and measured usage.", status: CAP.dashboard },
            { name: "Search settings and brand profile", detail: "Page metadata, redirects, sitemap and a versioned brand profile.", status: CAP.searchSettings },
          ],
        },
        {
          id: "early",
          icon: "info",
          title: "Early version",
          summary: "Works today with stated limits.",
          rows: [
            { name: "Chat Everything assistant", detail: "Common tasks by chat or voice. Order changes, pictures and team invitations still need the normal screens.", status: CAP.chatAssistant },
            { name: "Your own AI key, AI drafts and AI images", detail: "Built and covered by automated tests. Not yet confirmed with a live merchant account. AI stays off without a key.", status: CAP.ownAiKey },
            { name: "AI spending controls", detail: "Monthly limits, usage records and masking of secrets.", status: CAP.aiControls },
            { name: "WooCommerce connector", detail: "Read-only import and signed webhooks. Tested with a simulated store, not yet with a live one.", status: CAP.wooCommerce },
            { name: "Apparel and fashion template", detail: "The pilot industry. The standard product form does not use its size and colour definitions yet.", status: CAP.apparelPack },
            { name: "Team invitations, password reset and email verification", detail: "Built. No email provider is connected, so invitation links are shared by hand.", status: CAP.teamInvites },
            { name: "Shopper accounts and reviews", detail: "Built. Sign-up needs a confirmation email, so it opens when an email provider is connected.", status: CAP.customerAccounts },
          ],
        },
        {
          id: "in-development",
          icon: "automations",
          title: "In development",
          summary: "Partly built. Not usable for real business yet.",
          rows: [
            { name: "Automation", detail: "The rules engine is built and tested. There is no screen to create rules, and no message leaves the platform.", status: CAP.automationEngine },
            { name: "Custom domains", detail: "You can add a domain and check its DNS. Going live depends on hosting, which is not chosen yet.", status: CAP.customDomains },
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
            { name: "Courier booking and labels", detail: "Needs a courier provider.", status: CAP.shippingCarriers },
            { name: "Size and colour grid, and a second industry", detail: "Faster variant entry, and proof that templates are data, not code.", status: CAP.otherIndustries },
            { name: "Orders and customers from website events", detail: "Turning stored events into records you can work with.", status: CAP.eventProcessing },
            { name: "Stock locations", detail: "Stock held per shop or warehouse.", status: CAP.stockLocations },
            { name: "Forecasts and trends", detail: "Looking ahead from your own order history.", status: CAP.trends },
            { name: "Shopper assistant", detail: "Help for your customers on the storefront.", status: CAP.shopperAssistant },
            { name: "Shopify connector and outbound webhooks", detail: "More ways to connect.", status: CAP.shopify },
            { name: "Tamil and English interface", detail: "The merchant screens in two languages. The assistant already understands Tamil.", status: CAP.tamil },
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
