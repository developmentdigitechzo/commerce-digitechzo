import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const createStore: MarketingPageContent = {
  meta: {
    path: "/create-store",
    title: "Create a New Store",
    description:
      "Set up a new online store step by step: store details, an industry template, products, cash on delivery checkout and a publish checklist that only shows what is real.",
  },
  hero: {
    eyebrow: "Create a New Store",
    title: "A store that is ready when the checklist says it is.",
    lead: "Start with your store details, add products, review payments, shipping and policies, then publish. The checklist is built from the real state of your store, so nothing is marked done until it is.",
    visual: "checklist",
    note: "Checkout works with cash on delivery today. Online payments are planned.",
  },
  blocks: [
    {
      kind: "steps",
      eyebrow: "How it works",
      title: "From sign-up to a published store",
      intro: "A short path with no dead ends. Steps that are not built yet are shown as unavailable, never as complete.",
      items: [
        { title: "Create your account", body: "Sign up and choose Create a New Store. The other path, connecting an existing store, stays available at any time.", status: CAP.accounts },
        { title: "Enter store details", body: "Name, country, currency and time zone. Each is checked before the draft store is created.", status: CAP.nativeStore },
        { title: "Choose an industry template", body: "Preview what a template adds, apply it, and roll back if it is not right. Apparel and fashion is the pilot.", status: CAP.apparelPack },
        { title: "Add products and stock", body: "Create products and variants. Stock is kept in a ledger that records every movement.", status: CAP.catalogue },
        { title: "Review payments, shipping and policies", body: "Cash on delivery is on. Confirm your shipping and tax review, and publish returns, privacy and terms in your own words.", status: CAP.setupChecklist },
        { title: "Publish", body: "When every item on the checklist is real, publish the store. You can unpublish and republish at any time.", status: CAP.storefront },
      ],
    },
    {
      kind: "split",
      eyebrow: "Industry templates",
      title: "Start from a structure that fits your trade.",
      body: "A template adds the definitions your industry needs. You see the changes before they are applied, and shipping and tax values are never changed for you.",
      bullets: [
        { text: "Apparel and fashion pilot template", status: CAP.apparelPack },
        { text: "Preview, apply and roll back", status: CAP.templateEngine },
        { text: "Other industries", status: CAP.otherIndustries },
      ],
      visual: "template",
      tone: "muted",
      link: { href: "/industries", label: "See industries" },
    },
    {
      kind: "split",
      eyebrow: "Orders",
      title: "Take orders and keep stock honest.",
      body: "Shoppers add to a cart and check out with cash on delivery. Each order lowers stock through the ledger, and a cancelled order releases it once.",
      bullets: [
        { text: "Cart and checkout with cash on delivery", status: CAP.cashOnDelivery },
        { text: "Order list, status steps, cancel and refund record", status: CAP.orders },
        { text: "Private order link for the buyer", status: CAP.orderLink },
        { text: "Online payments", status: CAP.onlinePayments },
      ],
      visual: "orders",
      reverse: true,
    },
    {
      kind: "split",
      eyebrow: "Your address",
      title: "A store address now. Your own domain next.",
      body: "Every store has an address on the platform. You can add your own domain and check its DNS records. Custom domains are in preparation: serving them with a secure certificate depends on hosting that is not chosen yet, so no domain is shown as live.",
      bullets: [
        { text: "Store address on the platform", status: CAP.storeAddress },
        { text: "Search settings, sitemap and redirects", status: CAP.searchSettings },
        { text: "Custom domains (in preparation)", status: CAP.customDomains },
      ],
      visual: "domain",
      tone: "muted",
    },
    {
      kind: "comparison",
      eyebrow: "At a glance",
      title: "What a new store includes",
      caption: "Status of each part of a new store",
      columns: ["Part of the store", "Status", "Notes"],
      rows: [
        { label: "Products, categories and variants", cells: [{ status: CAP.catalogue }, "Product images are planned."] },
        { label: "Stock ledger", cells: [{ status: CAP.stockLedger }, "Every movement is an entry."] },
        { label: "Cash on delivery checkout", cells: [{ status: CAP.cashOnDelivery }, "No emails or messages are sent yet."] },
        { label: "Online payments", cells: [{ status: CAP.onlinePayments }, "Needs a payment provider."] },
        { label: "Shipping carriers and tax invoices", cells: [{ status: CAP.shippingCarriers }, "You confirm your own shipping and tax review today."] },
        { label: "Coupons, returns and exchanges", cells: [{ status: CAP.coupons }, "Not started."] },
        { label: "Custom domain", cells: [{ status: CAP.customDomains }, "DNS check is built. Secure go-live depends on hosting."] },
      ],
    },
    {
      kind: "faq",
      title: "Questions about creating a store",
      tone: "muted",
      items: [
        { q: "How long does setup take?", a: "The steps are short, and you can save a draft and return. How long it takes depends on how many products and policies you need to enter." },
        { q: "Do I need a developer?", a: "No. Setup is done through forms and a checklist in plain language." },
        { q: "Can customers pay online?", a: "Not yet. Cash on delivery is available. Online payments are planned." },
        { q: "Can I use my own domain?", a: "You can add it and verify its DNS records now. Custom domains are in preparation, and a domain is never shown as live until its certificate is confirmed." },
        { q: "What if I already have a website?", a: "Use Connect Existing Store instead. You keep your website and connect it without moving anything." },
      ],
    },
  ],
};
