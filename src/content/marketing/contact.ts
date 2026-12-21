import type { MarketingPageContent } from "./types";

/** The contact details themselves live in ./company.ts (one place to edit). */
export const contact: MarketingPageContent = {
  meta: {
    path: "/contact",
    title: "Contact",
    description:
      "Contact DigiTechzo Commerce by email or phone, or find our office addresses in Madurai, India and Las Vegas, United States.",
  },
  hero: {
    eyebrow: "Contact",
    title: "Talk to us.",
    lead: "Questions about the product, early access or connecting your store? Email or call us. DigiTechzo Commerce is a product of DigiTechzo.",
    hideCtas: true,
  },
  blocks: [
    {
      kind: "contactDetails",
      title: "How to reach us",
      intro: "There is no contact form yet. Email is the best way to reach us for sales, support and security reports.",
      emailLabel: "Email",
      phoneLabel: "Phone",
      websiteLabel: "Company website",
      officesLabel: "Offices",
    },
    {
      kind: "featureGrid",
      eyebrow: "Before you write",
      title: "You may find the answer here",
      tone: "muted",
      columns: 3,
      items: [
        { icon: "overview", title: "What is available today", body: "Every capability is labelled with its real status.", href: "/features", linkLabel: "View features" },
        { icon: "developers", title: "Connecting a website", body: "The event API, keys and response codes.", href: "/developers", linkLabel: "For developers" },
        { icon: "team", title: "Security practices", body: "What is implemented, and what we do not claim yet.", href: "/security", linkLabel: "Read about security" },
      ],
    },
  ],
};
