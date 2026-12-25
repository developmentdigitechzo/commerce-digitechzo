import type { MarketingPageContent } from "./types";

export const security: MarketingPageContent = {
  meta: {
    path: "/security",
    title: "Security",
    description:
      "The security practices that are implemented in DigiTechzo Commerce today, in plain language, and a clear list of what we do not claim yet.",
  },
  hero: {
    eyebrow: "Security",
    title: "What we do today, and what we do not claim.",
    lead: "This page lists only practices that are implemented and tested in the product. It also says plainly what is not in place yet, so you can make an informed decision.",
    visual: "roles",
  },
  blocks: [
    {
      kind: "featureGrid",
      eyebrow: "Implemented",
      title: "Practices in the product today",
      columns: 3,
      items: [
        { icon: "stores", title: "Separation between businesses", body: "Every record belongs to one business, and every query is filtered by it. Another business's data is treated exactly like data that does not exist.", status: "available" },
        { icon: "team", title: "Role-based access", body: "Five roles with different permissions. Permission checks run on the server for every protected action, not only in the interface.", status: "available" },
        { icon: "developers", title: "Keys and sessions stored as hashes", body: "API keys and session tokens are never stored in readable form. A key is shown once when it is created.", status: "available" },
        { icon: "settings", title: "Protected passwords", body: "Passwords are stored using a slow, salted hashing method designed for passwords. Sign-in attempts are throttled.", status: "available" },
        { icon: "search", title: "Audit records", body: "Key actions are recorded with who did them and when. Owners and admins can review them on the Activity page.", status: "available" },
        { icon: "analytics", title: "Rate limiting", body: "Sign-in, public store actions and the event API are rate limited to slow down abuse.", status: "available" },
        { icon: "preview", title: "Browser protections", body: "Pages are sent with a strict content security policy, cannot be framed by other sites and load no third-party scripts.", status: "available" },
        { icon: "ai", title: "AI safeguards", body: "Secrets and card numbers are masked before any text is passed to an AI provider. Your own AI key is stored encrypted and never shown again. AI use on the platform has a monthly limit.", status: "early" },
        { icon: "orders", title: "Private order links", body: "A buyer opens an order through a private link. Only a hash of the link token is stored.", status: "available" },
      ],
    },
    {
      kind: "split",
      eyebrow: "Access",
      title: "Hiding a button is not security.",
      body: "Each role is checked by the server on every request. Identity is never taken from what the browser sends: the event API derives the store from the key alone.",
      bullets: [
        { text: "Owner, admin, manager, staff and analyst roles" },
        { text: "Store and business identity resolved on the server" },
        { text: "Impossible status changes are refused" },
      ],
      visual: "roles",
      tone: "muted",
    },
    {
      kind: "prose",
      title: "What we do not claim yet",
      paragraphs: [
        "We would rather tell you what is missing than let you assume it exists. The following are not in place today.",
      ],
      bullets: [
        "No independent security certification or external audit has been completed.",
        "No availability figure or service level is promised. Production hosting has not been chosen.",
        "Backups exist as tested scripts only. There is no backup schedule or off-site copy yet.",
        "No independent penetration test has been carried out. An internal threat model exists and has not been independently reviewed.",
        "Two-step sign-in for merchants is not available.",
        "Email verification and password reset are built, but no email provider is connected, so these emails do not reach anyone yet.",
        "No live AI provider has been confirmed with a merchant key yet. The checks so far are automated tests.",
        "No statement is made about compliance with any specific data protection law. Legal texts are drafts pending review.",
      ],
    },
    {
      kind: "faq",
      title: "Security questions",
      tone: "muted",
      items: [
        { q: "Can staff at another business see my data?", a: "No. Records are separated per business in the database, and this is covered by automated tests." },
        { q: "Can you read my API key?", a: "No. Only a hash is stored. If you lose a key, rotate it to get a new one." },
        { q: "Do you hold any security certifications?", a: "No. None are held and none are claimed." },
        { q: "How do I report a security concern?", a: "Write to the email address on the contact page and put Security in the subject line. A dedicated security address is not set up yet." },
      ],
    },
  ],
};
