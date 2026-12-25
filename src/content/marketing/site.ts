/** Shared site content: brand lines, navigation, footer and the two primary calls to action. */

export const BRAND = {
  name: "DigiTechzo Commerce",
  tagline: "Commerce, Connected.",
  category: "Intelligent Commerce Operating Platform",
  positioning: "The intelligent operating platform for modern commerce.",
} as const;

/** The two equal merchant journeys. Sign-up is the entry to onboarding, where the same two paths are offered. */
export const PRIMARY_CTAS = {
  create: { href: "/signup?path=create", label: "Create a New Store" },
  connect: { href: "/signup?path=connect", label: "Connect Existing Store" },
} as const;

export const CTA_BAND = {
  title: "Start with the path that fits your business.",
  body: "Create a new store, or keep the store you already run and connect it. Both paths share one workspace.",
  note: "Early access. Capabilities are listed as available only when they are built and tested.",
} as const;

export interface NavLink {
  href: string;
  label: string;
}

export const HEADER_NAV: NavLink[] = [
  { href: "/features", label: "Features" },
  { href: "/create-store", label: "Create a store" },
  { href: "/connect-store", label: "Connect a store" },
  { href: "/ai", label: "AI" },
  { href: "/industries", label: "Industries" },
  { href: "/developers", label: "Developers" },
  { href: "/pricing", label: "Pricing" },
];

export const HEADER_ACTIONS = {
  signIn: { href: "/login", label: "Sign in" },
  start: { href: "/signup", label: "Get started" },
  menuLabel: "Menu",
  menuCloseLabel: "Close menu",
  skipLabel: "Skip to main content",
  homeLabel: "DigiTechzo Commerce home",
  navLabel: "Main",
  mobileNavLabel: "Mobile",
} as const;

export const FOOTER_GROUPS: { title: string; links: NavLink[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/create-store", label: "Create a New Store" },
      { href: "/connect-store", label: "Connect Existing Store" },
      { href: "/ai", label: "Chat Everything" },
      { href: "/operations", label: "Operations" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Solutions",
    links: [
      { href: "/industries", label: "Industries" },
      { href: "/industries/apparel", label: "Apparel and fashion" },
    ],
  },
  {
    title: "Developers",
    links: [
      { href: "/developers", label: "Developer overview" },
      { href: "/developers#event-api", label: "Event API" },
      { href: "/roadmap", label: "Roadmap" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/security", label: "Security" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/legal/privacy", label: "Privacy (draft)" },
      { href: "/legal/terms", label: "Terms (draft)" },
    ],
  },
];

export const FOOTER = {
  navLabel: "Footer",
  note: "Early access. Capabilities are listed as available only when they are built and tested.",
  copyright: "DigiTechzo Commerce",
} as const;

export const COMMON = {
  illustrationNote: "Illustration of the product screen with sample data.",
  previewNote: "Design preview of a feature in development. Not a shipped screen.",
  legendTitle: "What the labels mean",
  breadcrumbLabel: "Breadcrumb",
  home: "Home",
} as const;
