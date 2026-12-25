import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const industriesApparel: MarketingPageContent = {
  meta: {
    path: "/industries/apparel",
    title: "Apparel and fashion template",
    description:
      "The pilot industry template for clothing stores: apparel categories, a size guide, and fabric, care and fit details, with preview and rollback. An early version with stated limits.",
  },
  parents: [{ href: "/industries", label: "Industries" }],
  hero: {
    eyebrow: "Apparel and fashion · Early version",
    title: "Set up for sizes, colours and fabric from the start.",
    lead: "The apparel template adds the categories and details a clothing business needs. It is the pilot template and an early version. The photo product flow asks for fabric, fit, occasion and care. The standard product form does not yet.",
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
            { name: "Size option", detail: "A size option with S, M, L, XL and XXL as starting values. Recorded as a definition. You still type the size on each variant.", status: CAP.apparelPack },
            { name: "Colour option", detail: "A free-text colour option. Recorded as a definition. You still type the colour on each variant.", status: CAP.apparelPack },
            { name: "Fabric, care and fit", detail: "Asked in the photo product flow and shown on the product page when you fill them in. Fit offers regular, slim, relaxed and oversized.", status: CAP.apparelPack },
            { name: "Size guide", detail: "Enter your own measurements per size. The table shows on the product page.", status: "available" },
            { name: "Size and colour grid", detail: "Create every size and colour of a product in one step.", status: CAP.apparelVariantForm },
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
            { name: "Exchange on a return request", detail: "A shopper can ask for an exchange. You approve it and enter the replacement as a new order.", status: CAP.returns },
            { name: "Virtual try-on", detail: "Shoppers see an AI preview on their own photo. Needs your own AI key with image support and is off until you switch it on.", status: CAP.aiDrafts },
            { name: "Back-in-stock notice", detail: "Tell a shopper when their size returns. Needs a messaging provider.", status: "planned" },
            { name: "Exchange offered before a refund", detail: "Suggest another size or colour automatically and create the replacement order.", status: "planned" },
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
        { q: "Is there a size chart?", a: "Yes. With the apparel template you can enter measurements for each size on a product. Nothing is filled in or converted for you." },
      ],
    },
  ],
};
