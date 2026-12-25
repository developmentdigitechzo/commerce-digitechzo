import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const industriesApparel: MarketingPageContent = {
  meta: {
    path: "/industries/apparel",
    title: "Apparel and fashion template",
    description:
      "The pilot industry template for clothing stores: size and colour options, fabric, care and fit definitions, with preview and rollback. An early version with stated limits.",
  },
  parents: [{ href: "/industries", label: "Industries" }],
  hero: {
    eyebrow: "Apparel and fashion · Early version",
    title: "Set up for sizes, colours and fabric from the start.",
    lead: "The apparel template adds the definitions a clothing business needs. It is the pilot template and an early version: the definitions are recorded, and product forms do not use them yet.",
    visual: "template",
    note: "Early version. Read the limits below before you rely on it.",
  },
  blocks: [
    {
      kind: "capabilities",
      eyebrow: "Inside the template",
      title: "What the apparel template adds",
      intro: "Each line states exactly what works today.",
      showLegend: true,
      groups: [
        {
          title: "Product definitions",
          icon: "products",
          rows: [
            { name: "Size option", detail: "A size option with S, M, L, XL and XXL as starting values. Recorded as a definition.", status: CAP.apparelPack },
            { name: "Colour option", detail: "A free-text colour option. Recorded as a definition.", status: CAP.apparelPack },
            { name: "Fabric, care and fit", detail: "Fields for fabric, care instructions and fit (regular, slim, relaxed, oversized). Recorded as definitions.", status: CAP.apparelPack },
            { name: "Size and colour entry in the product form", detail: "Using these definitions when you create a product.", status: CAP.apparelVariantForm },
          ],
        },
        {
          title: "Applying the template",
          icon: "settings",
          rows: [
            { name: "Preview before applying", detail: "See what would be added to your store.", status: CAP.templateEngine },
            { name: "Add only what is missing", detail: "Existing settings stay as they are unless you choose to override them.", status: CAP.templateEngine },
            { name: "Roll back", detail: "Return to the previous configuration version.", status: CAP.templateEngine },
          ],
        },
        {
          title: "Apparel workflows",
          icon: "automations",
          rows: [
            { name: "Back-in-stock notice", detail: "Tell a shopper when their size returns. Needs a messaging provider.", status: "planned" },
            { name: "Exchange before refund", detail: "Offer a different size or colour on a return request.", status: "planned" },
            { name: "Pre-orders", detail: "Take orders ahead of stock arriving.", status: "planned" },
          ],
        },
      ],
    },
    {
      kind: "split",
      eyebrow: "Selling",
      title: "The rest of the store works as for any business.",
      body: "Products, stock, cart, cash on delivery checkout and orders are the same shared foundation every store uses.",
      bullets: [
        { text: "Catalogue and variants", status: CAP.catalogue },
        { text: "Stock ledger", status: CAP.stockLedger },
        { text: "Cash on delivery checkout and orders", status: CAP.cashOnDelivery },
      ],
      visual: "orders",
      tone: "muted",
      link: { href: "/create-store", label: "See how a new store is created" },
    },
    {
      kind: "faq",
      title: "Questions about the apparel template",
      items: [
        { q: "Who can apply the template?", a: "Owners, admins and managers of a store." },
        { q: "Can I undo it?", a: "Yes. Roll back returns the store to its previous configuration version." },
        { q: "Is there a size chart?", a: "Not yet. The template records size, colour, fabric, care and fit definitions today." },
      ],
    },
  ],
};
