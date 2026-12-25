import type { MarketingPageContent } from "./types";

export const about: MarketingPageContent = {
  meta: {
    path: "/about",
    title: "About",
    description:
      "DigiTechzo Commerce is a product of DigiTechzo, a business growth technology company headquartered in Madurai, India. Read why we are building it and how we work.",
  },
  hero: {
    eyebrow: "About",
    title: "Commerce, Connected.",
    lead: "DigiTechzo Commerce is the intelligent operating platform for modern commerce. Build your store. Connect your ecosystem. Automate your operations. Understand your growth.",
  },
  blocks: [
    {
      kind: "prose",
      title: "Who is behind it",
      paragraphs: [
        "DigiTechzo Commerce is a product of DigiTechzo, a business growth technology company headquartered in Madurai, Tamil Nadu, India, and founded in 2022.",
        "DigiTechzo works across websites, mobile apps, custom software, AI and automation, and digital growth. DigiTechzo Commerce brings that experience into one product for businesses that sell.",
      ],
    },
    {
      kind: "prose",
      title: "Why \u201cCommerce, Connected.\u201d",
      tone: "muted",
      paragraphs: [
        "Running a commerce business usually means stitching tools together: one for the store, another for stock, another for messages, another for reports. The numbers disagree, and the owner ends up doing the joining by hand.",
        "We are building one platform with connected parts instead. A price, a stock count or a brand rule lives in one place and is used everywhere. An order placed online and a sale made in a shop should move the same stock number.",
        "Connected also describes how you start. You should not have to rebuild a business to use better tools, so connecting the store you already run is a first-class path, equal to creating a new one.",
      ],
    },
    {
      kind: "featureGrid",
      eyebrow: "Two equal journeys",
      title: "Start where you are",
      columns: 2,
      items: [
        { icon: "stores", title: "Create a New Store", body: "Launch and manage a store on DigiTechzo Commerce, from products and stock to checkout and orders.", href: "/create-store", linkLabel: "How creating a store works" },
        { icon: "integrations", title: "Connect Existing Store", body: "Keep the commerce website you already run and connect it, without migrating anything.", href: "/connect-store", linkLabel: "How connecting works" },
      ],
    },
    {
      kind: "featureGrid",
      eyebrow: "Six pillars",
      title: "What makes the platform one system",
      intro: "The goal is not more features. It is six strengths that depend on each other.",
      tone: "muted",
      columns: 3,
      items: [
        { icon: "overview", title: "One unified merchant experience", body: "One workspace, one admin and one status language." },
        { icon: "storefront", title: "Industry-specific workflows", body: "Templates that change how the business runs, not only how it looks." },
        { icon: "ai", title: "AI content, search and creative", body: "AI that works from your own catalogue and brand, with your approval." },
        { icon: "settings", title: "Adaptive customisation", body: "New industries added as data, with preview and rollback." },
        { icon: "inventory", title: "Online, in-store, stock and billing together", body: "One order record and one stock ledger across channels." },
        { icon: "check", title: "Easy for non-technical merchants", body: "Plain language, few steps, and chat or voice when you prefer it." },
      ],
    },
    {
      kind: "featureGrid",
      eyebrow: "How we build",
      title: "Principles we hold ourselves to",
      columns: 3,
      items: [
        { icon: "check", title: "Status tells the truth", body: "Nothing is shown as done when it is only queued, and nothing is listed as available before it is built and tested." },
        { icon: "team", title: "Privacy by separation", body: "Each business's data is kept apart from every other, and access is checked on the server for every action." },
        { icon: "stores", title: "Merchant-first simplicity", body: "Defaults work without setup. Advanced options stay out of the way until they are needed." },
        { icon: "info", title: "No unsupported claims", body: "If something is planned, we say planned. We do not publish figures or badges we cannot back up." },
        { icon: "overview", title: "One source of truth", body: "A fact is stored once and read everywhere, so screens do not disagree." },
        { icon: "ai", title: "AI with limits", body: "AI use is bounded by spending limits, confirmations and masking of sensitive data." },
      ],
    },
    {
      kind: "prose",
      title: "Where the product is today",
      tone: "muted",
      paragraphs: [
        "DigiTechzo Commerce is in early access. Built and tested today: accounts and roles, stores, products and photos, stock, cash on delivery checkout, orders, coupons, delivery zones, tax and invoices, returns, counter billing, day closing, reports, a blog, and the event API for connected websites.",
        "Chat Everything and the WooCommerce connection are early versions. Online payments, live customer messaging, courier booking, Shopify and more industry templates are planned. The roadmap shows the status of each, and the contact page lists how to reach us.",
      ],
    },
  ],
};
