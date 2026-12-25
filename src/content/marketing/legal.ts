import { COMPANY } from "./company";
import type { MarketingPageContent } from "./types";

/**
 * First-draft legal texts. NOT reviewed by legal counsel: the notice below stays and the pages stay `noindex`
 * until review. They describe what the product does today; they do not claim compliance with any law or standard.
 */
const DRAFT_NOTICE = {
  kind: "notice" as const,
  title: "This document is a draft and has not yet been reviewed by legal counsel.",
  body: "It describes how the service works today and how we intend to operate it. It is not yet in force and may change after legal review.",
};

const UPDATED = "Draft dated 25 December 2026";
const CONTACT = `Email ${COMPANY.email}.`;

export const legalPrivacy: MarketingPageContent = {
  meta: {
    path: "/legal/privacy",
    title: "Privacy notice (draft)",
    description: "Draft privacy notice for DigiTechzo Commerce. It has not yet been reviewed by legal counsel and is not yet in force.",
    noindex: true,
  },
  hero: {
    eyebrow: "Legal · Draft",
    title: "Privacy notice",
    lead: "How DigiTechzo Commerce handles information about merchants, their teams and their shoppers.",
    hideCtas: true,
  },
  blocks: [
    DRAFT_NOTICE,
    {
      kind: "document",
      updated: UPDATED,
      sections: [
        {
          title: "1. Who we are",
          paragraphs: [
            "DigiTechzo Commerce (the service) is a product of DigiTechzo, headquartered in Madurai, Tamil Nadu, India. In this notice, we, us and our mean DigiTechzo.",
            "A merchant is a business that uses the service. A shopper is a customer of a merchant.",
          ],
        },
        {
          title: "2. Two roles: merchant and platform",
          paragraphs: [
            "For information about a merchant's shoppers, the merchant decides why and how that information is used. The merchant is the controller of shopper data, and we handle it on the merchant's behalf and instructions as a processor. Shoppers should read the privacy policy published by the store they buy from.",
            "For information about merchant accounts and team members, and for visitors to this website, we decide why and how it is used.",
          ],
        },
        {
          title: "3. Information we collect from merchants",
          bullets: [
            "Account details: name, email address and a password, which is stored only as a salted hash.",
            "Workspace and store details: business and store names, country, currency, time zone, team roles, settings, policies and brand profile.",
            "Commerce content: products, prices, photos, stock entries, blog posts and storefront content the merchant enters.",
            "Assistant messages typed or dictated by the merchant's team, and the results of the requests. The service does not record or store audio. The browser may use its own speech service to turn speech into text.",
            "Connection keys the merchant saves, such as an AI provider key or WooCommerce keys, stored encrypted.",
            "Technical records: sign-in sessions, API key hashes, audit records of key actions, request logs with secrets masked, and usage counts.",
            "Website visitors: a currency preference, if chosen on the pricing page.",
          ],
        },
        {
          title: "4. Information we handle about shoppers, for merchants",
          bullets: [
            "Order details a shopper enters at checkout on a store created on the service, such as name, contact details, delivery address and the items ordered.",
            "Event data a merchant's own website sends through the event API, which may include order and customer identifiers chosen by the merchant.",
            "Shopper account details when a shopper signs up with a store: name, email address, a password stored only as a salted hash, saved addresses, wishlist and product reviews.",
            "Products and recent orders copied from a merchant's WooCommerce store, when the merchant connects it.",
            "A photo a shopper chooses to upload for virtual try-on, only in stores that switch it on. It is sent to the merchant's AI provider for that one request and is not stored by the service.",
            "Card numbers are not collected or stored by the service. Online card payments are not available today.",
          ],
        },
        {
          title: "5. How information is used",
          bullets: [
            "To provide the service: sign-in, store management, checkout, orders and stock.",
            "To keep the service secure: rate limiting, audit records and investigation of misuse.",
            "To measure usage of the service, such as counts of products, orders and events.",
            "To contact merchants about their account or the service.",
          ],
          paragraphs: ["We do not sell personal information, and we do not use shopper data for our own marketing."],
        },
        {
          title: "6. AI features",
          paragraphs: [
            "AI features are an early version. The service does not switch on a live AI provider by default. A built-in assistant answers common requests without sending anything to an AI provider. A merchant can save its own key for an AI provider of its choice.",
            "When a merchant uses its own key, the text or picture needed for a request is sent to the provider the merchant selected, under that provider's terms with the merchant. Before any text is sent, the service masks secrets such as keys, passwords and card numbers. AI use is recorded. Monthly limits apply, except to chat on the merchant's own key.",
          ],
        },
        {
          title: "7. Cookies and browser storage",
          bullets: [
            "A session cookie keeps a merchant signed in. It expires after 30 days.",
            "A separate session cookie keeps a shopper signed in to one store, if the shopper has an account there.",
            "A preference cookie remembers a currency chosen on the pricing page.",
            "On a storefront, the shopper's browser stores the cart as product variant identifiers and quantities, and a list of recently viewed products.",
            "The service loads no third-party scripts and sets no advertising or third-party tracking cookies.",
          ],
        },
        {
          title: "8. Sharing and sub-processors",
          paragraphs: [
            "No third-party sub-processors are engaged for the service today. Production hosting, payment, email and messaging providers have not been selected. An AI provider that a merchant connects with its own key is the merchant's choice and works under the merchant's own agreement.",
            "This section will list each provider, and what it is used for, before the service relies on it. Information may also be disclosed where the law requires it.",
          ],
        },
        {
          title: "9. Retention",
          paragraphs: [
            "Account and store data are kept while the account is open. Sign-in sessions expire after 30 days. Events are accepted only if they occurred within the last 30 days.",
            "Detailed retention periods and a deletion process for closed accounts are being defined and will be added here before this notice takes effect.",
          ],
        },
        {
          title: "10. Security",
          bullets: [
            "Each merchant's data is separated from every other merchant's in the database.",
            "Access is controlled by roles, and permissions are checked on the server.",
            "Passwords, API keys, session tokens and order link tokens are stored as hashes.",
            "Sign-in, public store actions and the event API are rate limited.",
            "Key actions are recorded in an audit trail.",
          ],
          paragraphs: ["No system is perfectly secure. The security page lists what is and is not in place."],
        },
        {
          title: "11. Your choices",
          paragraphs: [
            `Merchants and team members can ask to see, correct or delete their account information by contacting us. Shoppers should contact the store they bought from; we will help the merchant respond. ${CONTACT}`,
          ],
        },
        {
          title: "12. International processing",
          paragraphs: ["The location where data is hosted will be stated here once production hosting is selected."],
        },
        {
          title: "13. Changes to this notice",
          paragraphs: ["We will update this page when the notice changes and show the date of the current version."],
        },
        {
          title: "14. Contact",
          paragraphs: [`Questions about this notice: ${CONTACT}`],
        },
      ],
    },
  ],
};

export const legalTerms: MarketingPageContent = {
  meta: {
    path: "/legal/terms",
    title: "Terms of service (draft)",
    description: "Draft terms of service for DigiTechzo Commerce. They have not yet been reviewed by legal counsel and are not yet in force.",
    noindex: true,
  },
  hero: {
    eyebrow: "Legal · Draft",
    title: "Terms of service",
    lead: "The terms on which merchants use DigiTechzo Commerce.",
    hideCtas: true,
  },
  blocks: [
    DRAFT_NOTICE,
    {
      kind: "document",
      updated: UPDATED,
      sections: [
        {
          title: "1. About these terms",
          paragraphs: [
            "These terms apply to the use of DigiTechzo Commerce (the service), a product of DigiTechzo. By creating an account you agree to them on behalf of the business you represent (the merchant).",
          ],
        },
        {
          title: "2. The service",
          paragraphs: [
            "The service lets a merchant create a new online store or connect an existing commerce website, and manage products, stock, orders and related operations.",
            "The service is in early access. Capabilities are described on this website with their status: available, early version, in development or planned. Items that are in development or planned are not part of the service until they are released.",
          ],
        },
        {
          title: "3. Accounts and teams",
          bullets: [
            "You must give accurate information and keep your sign-in details confidential.",
            "The account owner is responsible for the people it gives access to and for the roles it assigns.",
            "API keys are shown once. You are responsible for keeping them secret and for rotating a key you believe is exposed.",
          ],
        },
        {
          title: "4. Merchant responsibilities",
          bullets: [
            "You are responsible for your store, your products, your prices and your dealings with your shoppers, including delivery, returns and refunds.",
            "You are responsible for the policies you publish and for meeting the laws that apply to your business, including tax, consumer and privacy laws.",
            "You are the controller of your shoppers' personal data. We handle it on your behalf as described in the privacy notice.",
          ],
        },
        {
          title: "5. Acceptable use",
          paragraphs: ["You must not use the service to:"],
          bullets: [
            "break the law or sell goods or services that are illegal where you sell them;",
            "send unsolicited or deceptive messages;",
            "upload malicious code, probe or bypass security, or access another merchant's data;",
            "send card numbers, passwords or other secrets through the event API;",
            "exceed published limits or interfere with the service for others.",
          ],
        },
        {
          title: "6. AI features and your AI key",
          paragraphs: [
            "AI features are an early version. You can use an AI provider of your choice with your own key. Your use of that provider is governed by your agreement with it, and its charges are yours.",
            "AI output can be wrong. You are responsible for reviewing AI output and the changes you ask the assistant to make. Some changes wait for your confirmation. Smaller changes are applied at once and reported to you.",
          ],
        },
        {
          title: "7. Fees",
          paragraphs: [
            "Fees are as published on the pricing page. No fee is charged before prices are published there and you have agreed to a plan. Taxes may apply.",
          ],
        },
        {
          title: "8. Your content and ours",
          paragraphs: [
            "You keep ownership of the content and data you put into the service. You give us permission to host and process it to provide the service to you.",
            "We keep ownership of the service, its software and its brand.",
          ],
        },
        {
          title: "9. Availability and changes",
          paragraphs: [
            "We aim to keep the service working and will act with reasonable care. No availability level is promised during early access. We may change or withdraw features, and will give notice of changes that materially reduce the service.",
          ],
        },
        {
          title: "10. Suspension and ending",
          paragraphs: [
            "You may stop using the service at any time. We may suspend or close an account that breaks these terms or creates a security risk, and will tell you why unless the law prevents it.",
          ],
        },
        {
          title: "11. Disclaimers and liability",
          paragraphs: [
            "The service is provided as it is described on this website at the time of use. To the extent the law allows, we are not liable for indirect or consequential loss, or for loss of profit, revenue or data. Limits on liability, including any cap, will be set out here after legal review.",
            "Nothing in these terms limits liability that cannot be limited by law.",
          ],
        },
        {
          title: "12. Governing law",
          paragraphs: ["These terms are governed by the laws of India. The courts that will have jurisdiction are to be confirmed."],
        },
        {
          title: "13. Changes to these terms",
          paragraphs: ["We will update this page when the terms change and show the date of the current version."],
        },
        {
          title: "14. Contact",
          paragraphs: [`Questions about these terms: ${CONTACT}`],
        },
      ],
    },
  ],
};
