/**
 * Single place where the marketing site states what is built. Each value was taken from docs/STATUS.md and
 * docs/COMPLETION_PLAN.md on the commit this file was written against. When a builder merges a capability,
 * change its status HERE and every page (features, roadmap, journeys) follows.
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
  in_development: "Being built now. Not usable yet.",
  planned: "Not started. No date is promised.",
};

export const STATUS_ORDER: CapabilityStatus[] = ["available", "early", "in_development", "planned"];

export const CAP = {
  // Accounts and workspace
  accounts: "available",
  teamRoles: "available",
  tenantIsolation: "available",
  auditRecording: "available",
  auditViewer: "planned",
  teamInvites: "in_development",
  passwordReset: "in_development",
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
  storefrontDesign: "in_development",
  storeAddress: "available",
  customDomains: "in_development",
  searchSettings: "available",
  onlinePayments: "planned",
  shippingCarriers: "planned",
  taxInvoices: "planned",
  coupons: "planned",
  returns: "planned",
  productImages: "planned",
  // Connected store
  eventApi: "available",
  apiKeys: "available",
  connectionStatus: "available",
  eventLog: "available",
  eventProcessing: "planned",
  wooCommerce: "in_development",
  shopify: "planned",
  outboundWebhooks: "planned",
  // Industry templates
  templateEngine: "early",
  apparelPack: "early",
  apparelVariantForm: "planned",
  otherIndustries: "planned",
  // AI
  aiControls: "early",
  brandProfile: "available",
  chatAssistant: "in_development",
  voiceInput: "in_development",
  ownAiKey: "in_development",
  blogAndCreative: "planned",
  shopperAssistant: "planned",
  // Automation and messaging
  automationEngine: "early",
  liveMessaging: "planned",
  // Insight
  dashboard: "available",
  usage: "available",
  trends: "planned",
  // Operations
  pos: "planned",
  invoices: "planned",
  stockAudit: "planned",
  dayClosing: "planned",
  // Ease of use
  mobileAdmin: "available",
  plainStatus: "available",
  tamil: "planned",
  // Commercial
  plansAndBilling: "planned",
} as const satisfies Record<string, CapabilityStatus>;
