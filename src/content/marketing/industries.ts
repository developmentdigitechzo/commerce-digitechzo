import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const industries: MarketingPageContent = {
  meta: {
    path: "/industries",
    title: "Industries",
    description:
      "Industry templates that carry real business structure, not only a theme. Apparel and fashion is the pilot template. Other industries are planned and are not available yet.",
  },
  hero: {
    eyebrow: "Industries",
    title: "A template should know your trade.",
    lead: "An industry template sets up the fields, options and rules a business of your kind needs. You preview it, apply it, and can roll it back. One industry is in pilot today.",
    visual: "template",
    note: "Apparel and fashion is an early version. All other industries are planned.",
  },
  blocks: [
    {
      kind: "featureGrid",
      eyebrow: "Templates",
      title: "One pilot today. More planned.",
      intro: "The planned list shows direction, not a commitment. It may change as we learn from merchants.",
      columns: 3,
      items: [
        { icon: "storefront", title: "Apparel and fashion", body: "Apparel categories, a size guide, and fabric, care and fit details in the photo product flow.", status: CAP.apparelPack, href: "/industries/apparel", linkLabel: "View the apparel template" },
        { icon: "products", title: "Cosmetics and beauty", body: "Shade variants, kits and batch details.", status: CAP.otherIndustries },
        { icon: "products", title: "Electronics and gadgets", body: "Specifications, warranty and serial details.", status: CAP.otherIndustries },
        { icon: "products", title: "Footwear", body: "Size systems, width and fit notes.", status: CAP.otherIndustries },
        { icon: "products", title: "Jewellery", body: "Material, weight and customisation.", status: CAP.otherIndustries },
        { icon: "products", title: "Packaged food", body: "Pack size, batch and expiry.", status: CAP.otherIndustries },
      ],
    },
    {
      kind: "steps",
      eyebrow: "How templates work",
      title: "Preview, apply, roll back",
      tone: "muted",
      items: [
        { title: "Preview", body: "See exactly what the template would add to your store before anything changes.", status: CAP.templateEngine },
        { title: "Apply", body: "By default a template only adds what is missing. Overriding existing settings is your explicit choice.", status: CAP.templateEngine },
        { title: "Roll back", body: "Each store keeps its configuration version, so a template change can be undone.", status: CAP.templateEngine },
      ],
    },
    {
      kind: "split",
      eyebrow: "Adaptive by design",
      title: "A new industry is data, not a new product.",
      body: "Templates inherit from a shared base and an industry archetype. Adding an industry means writing a data pack and a small number of capabilities. That claim will be proven when a second industry ships, and it has not shipped yet.",
      bullets: [
        { text: "Base, archetype and industry inheritance", status: CAP.templateEngine },
        { text: "Capabilities that are not built show as Planned inside the template", status: CAP.templateEngine },
        { text: "A second industry template", status: CAP.otherIndustries },
      ],
      visual: "template",
    },
    {
      kind: "faq",
      title: "Questions about industries",
      tone: "muted",
      items: [
        { q: "My industry is not listed. Can I still create a store?", a: "Yes. Every new store starts on the base configuration, which works without an industry template." },
        { q: "Does a template change my prices, shipping or tax?", a: "No. Shipping and tax values are never changed by a template." },
        { q: "Do templates make my store legally compliant for my industry?", a: "No. Templates set up fields and workflows. Legal and regulatory compliance remains your responsibility." },
      ],
    },
  ],
};
