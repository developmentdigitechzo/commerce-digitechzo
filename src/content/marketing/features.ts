import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const features: MarketingPageContent = {
  meta: {
    path: "/features",
    title: "Features",
    description:
      "One connected platform for stores, orders, stock, integrations, automation and AI. Every capability is labelled Available, Early version, In development or Planned.",
  },
  hero: {
    eyebrow: "Platform",
    title: "One platform. Six things that work together.",
    lead: "DigiTechzo Commerce is built around six connected strengths rather than a long list of separate tools. Each capability below carries an honest label, so you always know what you can use today.",
    visual: "dashboard",
  },
  blocks: [
    {
      kind: "featureGrid",
      eyebrow: "The six pillars",
      title: "Designed as one system",
      intro: "A fact such as a price, a stock count or a brand rule lives in one place and is used everywhere.",
      columns: 3,
      items: [
        { icon: "overview", title: "One unified merchant experience", body: "One workspace, one admin and one status language for every store you run.", href: "#unified", linkLabel: "See capabilities" },
        { icon: "storefront", title: "Industry-specific workflows", body: "An industry changes fields, stock rules and order flow, not only colours.", href: "#industry", linkLabel: "See capabilities" },
        { icon: "ai", title: "AI content, search and creative", body: "Search settings and a brand profile today. Chat-led control and AI drafting are on the way.", href: "#ai", linkLabel: "See capabilities" },
        { icon: "settings", title: "Adaptive customisation", body: "A new industry is added as a data pack, with preview and rollback, not a code fork.", href: "#adaptive", linkLabel: "See capabilities" },
        { icon: "inventory", title: "Online, in-store, stock and billing together", body: "One order record and one stock ledger, whatever the sales channel.", href: "#operations", linkLabel: "See capabilities" },
        { icon: "check", title: "Easy for non-technical merchants", body: "Plain language, few steps, a preview before you publish, and no developer needed.", href: "#ease", linkLabel: "See capabilities" },
      ],
    },
    {
      kind: "capabilities",
      eyebrow: "Capability status",
      title: "What you can use today, and what comes next",
      intro: "We list a capability as available only when it is built and tested. Everything else says so plainly.",
      tone: "muted",
      showLegend: true,
      groups: [
        {
          id: "unified",
          icon: "overview",
          title: "1. One unified merchant experience",
          summary: "A single admin for stores, products and orders, with roles enforced by the server.",
          rows: [
            { name: "Accounts and sign-in", detail: "Sign up, sign in and sign out, with protected passwords and throttled sign-in.", status: CAP.accounts },
            { name: "Team roles", detail: "Owner, admin, manager, staff and analyst, each with different permissions.", status: CAP.teamRoles },
            { name: "Merchant separation", detail: "One business can never see another's stores, keys, orders or events.", status: CAP.tenantIsolation },
            { name: "Dashboard", detail: "Orders, order value, payments to collect, low stock and best sellers from real orders only.", status: CAP.dashboard },
            { name: "Usage screen", detail: "Measured products, stores, staff, orders and events. Unmeasured values say so.", status: CAP.usage },
            { name: "Team invitations and password reset", detail: "Invite colleagues by email and recover access.", status: CAP.teamInvites },
            { name: "Audit trail viewer", detail: "Key actions are already recorded. A screen to review them is planned.", status: CAP.auditViewer },
          ],
        },
        {
          id: "industry",
          icon: "storefront",
          title: "2. Industry-specific workflows",
          summary: "Templates that carry real business structure for an industry.",
          rows: [
            { name: "Template engine", detail: "Preview, apply and roll back a template. Applying only adds what is missing unless you choose to override.", status: CAP.templateEngine },
            { name: "Apparel and fashion template", detail: "Pilot template. Size, colour, fabric, care and fit are recorded as definitions; product forms do not use them yet.", status: CAP.apparelPack },
            { name: "Size and colour in the product form", detail: "Variant entry designed for apparel.", status: CAP.apparelVariantForm },
            { name: "More industries", detail: "Further industry templates, each added as data.", status: CAP.otherIndustries },
          ],
        },
        {
          id: "ai",
          icon: "ai",
          title: "3. AI content, search and creative",
          summary: "AI that works from your own catalogue and brand, with your approval.",
          rows: [
            { name: "Search settings", detail: "Page titles, descriptions, redirects, sitemap and product structured data from real price and stock.", status: CAP.searchSettings },
            { name: "Brand profile", detail: "Voice, audience, approved and prohibited claims, with versions you can restore.", status: CAP.brandProfile },
            { name: "AI spending controls", detail: "A monthly limit per business, recorded cost estimates and masking of secrets. No live AI provider is connected yet.", status: CAP.aiControls },
            { name: "Chat Everything assistant", detail: "Run your store by chat or voice, with confirmations before changes.", status: CAP.chatAssistant },
            { name: "Bring your own AI key", detail: "Use the AI provider you choose, with your own key.", status: CAP.ownAiKey },
            { name: "Blog, AI drafting and creative studio", detail: "Content and marketing images drawn from your catalogue.", status: CAP.blogAndCreative },
          ],
        },
        {
          id: "adaptive",
          icon: "settings",
          title: "4. Adaptive customisation",
          summary: "Controlled change, always with a way back.",
          rows: [
            { name: "Versioned configuration", detail: "Every store records its configuration version. Template changes can be rolled back.", status: CAP.templateEngine },
            { name: "Storefront design controls", detail: "Section variants, customise, preview and publish for your storefront.", status: CAP.storefrontDesign },
            { name: "Second and third industries", detail: "Proof that a new industry needs data, not new code.", status: CAP.otherIndustries },
          ],
        },
        {
          id: "operations",
          icon: "inventory",
          title: "5. Online, in-store, stock and billing together",
          summary: "One order and one stock record across channels.",
          rows: [
            { name: "Catalogue", detail: "Products, categories and variants.", status: CAP.catalogue },
            { name: "Stock ledger", detail: "Every stock movement is recorded as an entry and never overwritten.", status: CAP.stockLedger },
            { name: "Cart and checkout", detail: "Public cart and checkout with cash on delivery.", status: CAP.cartCheckout },
            { name: "Orders", detail: "List, detail, status steps, cancel, cash collected and refund record.", status: CAP.orders },
            { name: "Online payments", detail: "Card and wallet payments through a payment provider.", status: CAP.onlinePayments },
            { name: "Point of sale, bills and invoices", detail: "In-store billing on the same order and stock records.", status: CAP.pos },
            { name: "Returns, stock audit and day closing", detail: "Back-office routines for shops.", status: CAP.returns },
          ],
        },
        {
          id: "ease",
          icon: "check",
          title: "6. Easy for non-technical merchants",
          summary: "Clear steps, clear status, no jargon.",
          rows: [
            { name: "Setup checklist", detail: "Shows what is done from real state and what is still needed before you publish.", status: CAP.setupChecklist },
            { name: "Truthful status", detail: "A connection shows Connected only after a real event arrives.", status: CAP.plainStatus },
            { name: "Works on a phone", detail: "Merchant screens are checked at phone width.", status: CAP.mobileAdmin },
            { name: "Chat and voice control", detail: "Ask for a change in your own words.", status: CAP.chatAssistant },
            { name: "Tamil and English interface", detail: "The merchant interface in two languages.", status: CAP.tamil },
          ],
        },
      ],
    },
    {
      kind: "split",
      eyebrow: "Connected stores",
      title: "Already selling somewhere else? Keep it.",
      body: "Connect a custom website with a single key and send events. Your existing site stays the source of truth for checkout and orders.",
      bullets: [
        { text: "Event API for custom websites", status: CAP.eventApi },
        { text: "WooCommerce connector", status: CAP.wooCommerce },
        { text: "Shopify connector", status: CAP.shopify },
      ],
      visual: "connection",
      link: { href: "/connect-store", label: "How connecting works" },
    },
    {
      kind: "faq",
      title: "Questions about what is available",
      tone: "muted",
      items: [
        { q: "Is everything on this page ready to use?", a: "No. Each capability is labelled. Available means built and tested. Early version means it works with the limits stated. In development and Planned items cannot be used yet." },
        { q: "Can I take online payments today?", a: "Not yet. Checkout works with cash on delivery. Online payments are planned and depend on a payment provider being connected." },
        { q: "Does the platform send messages to my customers?", a: "Not yet. The automation engine exists as an early version and writes to a test outbox only. Live email and messaging are planned." },
        { q: "When will planned items arrive?", a: "We do not promise dates. The roadmap page shows what is in development now and what is planned." },
      ],
    },
  ],
};
