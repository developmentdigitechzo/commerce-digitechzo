import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pageJsonLd, pageMetadata } from "@/components/marketing/metadata";
import { MARKETING_PAGES } from "@/content/marketing";
import { COMPANY } from "@/content/marketing/company";
import { BRAND, FOOTER_GROUPS, HEADER_NAV, PRIMARY_CTAS } from "@/content/marketing/site";
import { CAP, STATUS_LABEL } from "@/content/marketing/status";

const ROOT = path.resolve(__dirname, "../..");
const CONTENT_DIR = path.join(ROOT, "src/content/marketing");
const COMPONENT_DIR = path.join(ROOT, "src/components/marketing");
const ROUTE_DIR = path.join(ROOT, "src/app/(marketing)");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Claims the site must never make (CLAUDE.md rules 6, 7, 9; founder rule: no people, customers, awards). */
const BANNED: [string, RegExp][] = [
  ["ISO certification", /\bISO\b/],
  ["SOC 2", /\bSOC ?2\b/i],
  ["uptime number", /99\.9/],
  ["uptime", /\buptime\b/i],
  ["trusted by", /trusted by/i],
  ["bank-grade", /bank[- ]grade/i],
  ["military-grade", /military[- ]grade/i],
  ["#1", /#1\b/],
  ["No.1", /\bno\.? ?1\b/i],
  ["world's best", /world'?s (best|leading|first)/i],
  ["revolutionary", /revolutionary/i],
  ["guarantee", /guarantee/i],
  ["certified", /\bcertified\b/i],
  ["GDPR", /\bGDPR\b/],
  ["DPDP", /\bDPDP\b/],
  ["PCI", /\bPCI\b/],
  ["HIPAA", /\bHIPAA\b/],
  ["award", /\baward/i],
  ["powered by", /powered by/i],
  ["reference product name", /storehippo/i],
  ["client name", /zuhi|sanjanaa|digihub/i],
  ["leadership", /\b(founder|ceo|cto|co-founder)\b/i],
];

describe("marketing content", () => {
  const contentFiles = walk(CONTENT_DIR).filter((f) => f.endsWith(".ts"));
  const componentFiles = walk(COMPONENT_DIR).filter((f) => /\.tsx?$/.test(f));

  it("contains none of the banned claims", () => {
    const hits: string[] = [];
    for (const file of [...contentFiles, ...componentFiles]) {
      // Comments are instructions to developers, not site copy.
      const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const [name, re] of BANNED) if (re.test(text)) hits.push(`${path.relative(ROOT, file)}: ${name}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses the exact brand line", () => {
    expect(BRAND.tagline).toBe("Commerce, Connected.");
    expect(BRAND.name).toBe("DigiTechzo Commerce");
  });

  it("every page has a unique path, title and description of a sensible length", () => {
    const paths = MARKETING_PAGES.map((p) => p.meta.path);
    const titles = MARKETING_PAGES.map((p) => p.meta.title);
    const descriptions = MARKETING_PAGES.map((p) => p.meta.description);
    expect(new Set(paths).size).toBe(paths.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const p of MARKETING_PAGES) {
      expect(p.meta.title.length, p.meta.path).toBeGreaterThan(2);
      expect(p.meta.title.length, p.meta.path).toBeLessThanOrEqual(60);
      expect(p.meta.description.length, p.meta.path).toBeGreaterThanOrEqual(50);
      expect(p.meta.description.length, p.meta.path).toBeLessThanOrEqual(200);
      expect(p.hero.title.length, p.meta.path).toBeGreaterThan(0);
    }
  });

  it("builds metadata with canonical, Open Graph and robots for every page", () => {
    for (const p of MARKETING_PAGES) {
      const m = pageMetadata(p.meta);
      expect(m.title).toBe(p.meta.title);
      expect(m.description).toBe(p.meta.description);
      expect(m.alternates?.canonical).toBe(p.meta.path);
      expect(m.openGraph?.url).toBe(p.meta.path);
      expect(m.robots).toEqual(p.meta.noindex ? { index: false, follow: false } : { index: true, follow: true });
    }
  });

  it("every content page has a route that exports metadata from its content module, and nothing else is routed", () => {
    const routes = walk(ROUTE_DIR)
      .filter((f) => f.endsWith("page.tsx"))
      .map((f) => ({ route: `/${path.relative(ROUTE_DIR, path.dirname(f)).split(path.sep).join("/")}`, src: readFileSync(f, "utf8") }));
    expect(routes.map((r) => r.route).sort()).toEqual(MARKETING_PAGES.map((p) => p.meta.path).sort());
    for (const r of routes) {
      expect(r.src, r.route).toContain("export const metadata = pageMetadata(content.meta);");
      expect(r.src, r.route).not.toContain('"use client"');
    }
  });

  it("legal drafts stay out of search engines and carry the draft notice", () => {
    const legal = MARKETING_PAGES.filter((p) => p.meta.path.startsWith("/legal/"));
    expect(legal).toHaveLength(2);
    for (const p of legal) {
      expect(p.meta.noindex).toBe(true);
      const notice = p.blocks.find((b) => b.kind === "notice");
      expect(notice && notice.kind === "notice" ? notice.title : "").toBe("This document is a draft and has not yet been reviewed by legal counsel.");
    }
  });

  it("header, footer and in-page links point at real routes", () => {
    const known = new Set([...MARKETING_PAGES.map((p) => p.meta.path), "/", "/pricing", "/login", "/signup", "/app/developers"]);
    const hrefs = [
      ...HEADER_NAV.map((l) => l.href),
      ...FOOTER_GROUPS.flatMap((g) => g.links.map((l) => l.href)),
      PRIMARY_CTAS.create.href,
      PRIMARY_CTAS.connect.href,
    ];
    for (const p of MARKETING_PAGES) {
      for (const b of p.blocks) {
        if ("link" in b && b.link) hrefs.push(b.link.href);
        if (b.kind === "featureGrid") for (const it of b.items) if (it.href) hrefs.push(it.href);
      }
    }
    for (const href of hrefs) {
      if (href.startsWith("#")) continue;
      const bare = href.split(/[?#]/)[0]!;
      expect(known.has(bare), href).toBe(true);
    }
    expect(FOOTER_GROUPS.map((g) => g.title)).toEqual(["Product", "Solutions", "Developers", "Company", "Legal"]);
  });

  it("capability statuses use the four known labels", () => {
    for (const [key, value] of Object.entries(CAP)) expect(Object.keys(STATUS_LABEL), key).toContain(value);
    // Guardrails for claims that need an outside provider or are not built: they must never read as available.
    for (const key of ["onlinePayments", "liveMessaging", "shopify", "shippingCarriers", "otherIndustries", "plansAndBilling"] as const) expect(CAP[key]).toBe("planned");
    for (const key of ["chatAssistant", "voiceInput", "ownAiKey", "aiDrafts", "wooCommerce", "customDomains", "customerAccounts", "productReviews", "teamInvites", "passwordReset", "automationEngine"] as const) expect(CAP[key]).not.toBe("available");
  });

  it("every capability called available or early that has a screen of its own really has that screen, module and test", () => {
    const store = "src/app/app/stores/[storeId]";
    const mod = "src/server/modules";
    const EVIDENCE: Partial<Record<keyof typeof CAP, string[]>> = {
      auditViewer: ["src/app/app/settings/activity/page.tsx", `${mod}/audit-log.ts`, "tests/integration/audit-log.test.ts"],
      teamInvites: ["src/app/app/team/page.tsx", `${mod}/team.ts`, "tests/integration/account-lifecycle.test.ts"],
      storefrontDesign: [`${store}/design/page.tsx`, `${mod}/home-design.ts`, "tests/integration/home-design.test.ts"],
      shippingZones: [`${store}/shipping/page.tsx`, `${mod}/shipping.ts`, "tests/integration/commerce-essentials.test.ts"],
      taxInvoices: [`${store}/tax/page.tsx`, `${store}/orders/[orderId]/invoice/page.tsx`, `${mod}/order-invoice.ts`, "tests/integration/commerce-essentials.test.ts"],
      coupons: [`${store}/discounts/page.tsx`, `${mod}/discounts.ts`, "tests/integration/commerce-essentials.test.ts"],
      returns: [`${store}/returns/page.tsx`, `${mod}/order-returns.ts`, "tests/integration/commerce-essentials.test.ts"],
      productImages: [`${store}/products/product-photos.tsx`, `${mod}/media.ts`, "tests/integration/media-studio.test.ts"],
      customerAccounts: ["src/app/s/[slug]/account/[[...path]]/page.tsx", `${mod}/buyer-auth.ts`, "tests/integration/buyer.test.ts"],
      productReviews: [`${store}/reviews/page.tsx`, `${mod}/reviews.ts`, "tests/integration/buyer.test.ts"],
      wooCommerce: [`${store}/integration/page.tsx`, `${mod}/woocommerce.ts`, "tests/integration/woocommerce.test.ts"],
      templateEngine: [`${store}/template/page.tsx`, `${mod}/store-config.ts`, "tests/integration/templates.test.ts"],
      chatAssistant: ["src/app/app/assistant/page.tsx", "src/server/assistant/orchestrator.ts", "tests/integration/assistant.test.ts"],
      voiceInput: ["src/lib/speech.ts", "src/components/assistant/chat.tsx", "tests/e2e/assistant.spec.ts"],
      ownAiKey: ["src/app/app/settings/ai/page.tsx", `${mod}/ai-settings.ts`, "tests/integration/assistant.test.ts"],
      blog: [`${store}/blog/page.tsx`, `${mod}/blog.ts`, "tests/integration/blog.test.ts"],
      productStudio: [`${store}/products/studio/page.tsx`, `${mod}/product-studio.ts`, "tests/integration/media-studio.test.ts"],
      aiDrafts: [`${store}/ai-features/page.tsx`, `${mod}/product-copy.ts`, "tests/integration/media-studio.test.ts"],
      reports: [`${store}/reports/page.tsx`, `${mod}/reports.ts`, "tests/integration/reports.test.ts"],
      pos: [`${store}/counter/page.tsx`, `${mod}/counter.ts`, "tests/integration/unified-ops.test.ts"],
      invoices: [`${store}/counter/bills/[orderId]/page.tsx`, `${mod}/order-invoice.ts`, "tests/integration/unified-ops.test.ts"],
      stockAudit: [`${store}/stock-audit/page.tsx`, `${mod}/stock-audit.ts`, "tests/integration/unified-ops.test.ts"],
      dayClosing: [`${store}/day-close/page.tsx`, `${mod}/day-close.ts`, "tests/integration/unified-ops.test.ts"],
    };
    for (const [key, files] of Object.entries(EVIDENCE)) {
      expect(["available", "early"], key).toContain(CAP[key as keyof typeof CAP]);
      for (const f of files) expect(existsSync(path.join(ROOT, f)), `${key}: ${f}`).toBe(true);
    }
  });

  it("roadmap groups hold only items with the label of the group", () => {
    const groups = MARKETING_PAGES.find((p) => p.meta.path === "/roadmap")!.blocks.flatMap((b) => (b.kind === "capabilities" ? b.groups : []));
    expect(groups.map((g) => g.id)).toEqual(["available", "early", "in-development", "planned"]);
    for (const g of groups) for (const r of g.rows) expect(r.status, r.name).toBe(g.id!.replace("-", "_"));
  });

  it("contact details are written in one module only", () => {
    const leaks: string[] = [];
    for (const file of [...contentFiles, ...componentFiles]) {
      if (file.endsWith(`${path.sep}company.ts`)) continue;
      const text = readFileSync(file, "utf8");
      if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(text) || /\+\d[\d ]{8,}/.test(text) || /Villapuram|Badura/.test(text)) leaks.push(path.relative(ROOT, file));
    }
    expect(leaks).toEqual([]);
    expect(COMPANY.email).toBe("hello@digitechzo.com");
    expect(COMPANY.phones.map((p) => p.tel)).toEqual(["+919345139619", "+916379554975"]);
    expect(COMPANY.addresses).toHaveLength(2);
  });

  it("structured data only repeats what the page says", () => {
    for (const p of MARKETING_PAGES) {
      const ld = pageJsonLd(p, "https://example.test");
      expect(ld[0]).toMatchObject({ "@type": "WebPage", url: `https://example.test${p.meta.path}` });
      const faqs = p.blocks.flatMap((b) => (b.kind === "faq" ? b.items : []));
      expect(ld.some((d) => d["@type"] === "FAQPage")).toBe(faqs.length > 0);
    }
  });
});
