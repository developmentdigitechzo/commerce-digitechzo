/**
 * Single place where the marketing site states what is built. Each value was checked against the code (module,
 * screen and test), not against a plan. When a capability is merged, change its status HERE and every page
 * (features, roadmap, journeys) follows. tests/unit/marketing-content.test.ts ties each built label to its screen or module.
 *
 * Rule: "available" only for things that are built and covered by tests. No hosting or live provider is connected
 * yet, so nothing here implies a live public service.
 */
import type { CapabilityStatus } from "./types";

export const STATUS_LABEL: Record<CapabilityStatus, string> = {
  available: "Available",
  early: "Early version",
  in_development: "In development",
  planned: "Planned",
};

export const STATUS_MEANING: Record<CapabilityStatus, string> = {
  available: "Built and tested in the product.",
  early: "Works today with the limits stated next to it.",
  in_development: "Partly built. Not usable for real business yet.",
  planned: "Not started. No date is promised.",
};

export const STATUS_ORDER: CapabilityStatus[] = ["available", "early", "in_development", "planned"];

export const CAP = {
  // Accounts and workspace
  accounts: "available",
  teamRoles: "available",
  tenantIsolation: "available",
  auditRecording: "available",
  auditViewer: "available",
  teamInvites: "early",
  passwordReset: "early",
  // Native store
  twoPaths: "available",
  nativeStore: "available",
  setupChecklist: "available",
  catalogue: "available",
  stockLedger: "available",
  cartCheckout: "available",
  cashOnDelivery: "available",
  orders: "available",
  orderLink: "available",
  storefront: "available",
  storefrontDesign: "available",
  storeAddress: "available",
  // Adding a domain and checking its DNS works. It cannot go live until hosting is chosen.
  customDomains: "in_development",
  searchSettings: "available",
  onlinePayments: "planned",
  shippingCarriers: "planned",
  shippingZones: "available",
  taxInvoices: "available",
  coupons: "available",
  returns: "available",
  productImages: "available",
  // Built. Shopper sign-up needs a confirmation email, so it stays closed until an email provider is connected.
  customerAccounts: "early",
  productReviews: "early",
  // Connected store
  eventApi: "available",
  apiKeys: "available",
  connectionStatus: "available",
  eventLog: "available",
  eventProcessing: "planned",
  // Tested against a simulated WooCommerce only.
  wooCommerce: "early",
  shopify: "planned",
  outboundWebhooks: "planned",
  // Industry templates
  templateEngine: "available",
  apparelPack: "early",
  apparelVariantForm: "planned",
  otherIndustries: "planned",
  // AI
  aiControls: "early",
  brandProfile: "available",
  chatAssistant: "early",
  voiceInput: "early",
  ownAiKey: "early",
  blog: "available",
  /** Photo clean-up and template product drafts. Real edits, no AI key needed. */
  productStudio: "available",
  /** AI images, AI wording and apparel try-on: need the merchant's own key. */
  aiDrafts: "early",
  shopperAssistant: "planned",
  // Automation and messaging
  // Engine and worker are tested, but there is no merchant screen to create a rule.
  automationEngine: "in_development",
  liveMessaging: "planned",
  // Insight
  dashboard: "available",
  usage: "available",
  reports: "available",
  trends: "planned",
  // Operations
  pos: "available",
  invoices: "available",
  stockAudit: "available",
  stockLocations: "planned",
  dayClosing: "available",
  // Ease of use
  mobileAdmin: "available",
  plainStatus: "available",
  tamil: "planned",
  // Commercial
  plansAndBilling: "planned",
} as const satisfies Record<string, CapabilityStatus>;
