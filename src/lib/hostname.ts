/**
 * Custom-domain hostname validation (pure, no I/O). The result is always lowercase ASCII (punycode for
 * international names). Rejects: IPs, localhost and other special-use names, URLs/paths/ports, the platform's
 * own domains, invalid labels, undecodable punycode and look-alike mixed-alphabet labels.
 */
import { domainToUnicode } from "node:url";

export type HostnameCheck = { ok: true; hostname: string } | { ok: false; error: string };

export interface HostnameRules {
  /** STORE_ROOT_DOMAIN (may include a port); the platform's own storefront domain. */
  rootDomain?: string;
  /** Host of APP_URL (the merchant app). */
  appHost?: string;
}

/** Top-level labels that can never be a public merchant domain. */
const BLOCKED_TLDS = new Set(["localhost", "local", "internal", "invalid", "test", "example", "onion", "arpa", "lan", "home", "corp", "intranet"]);

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function bareHost(value: string | undefined): string {
  if (!value) return "";
  let v = value.trim().toLowerCase();
  v = v.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "");
  return v.replace(/:\d{1,5}$/, "").replace(/\.$/, "");
}

export function validateHostname(raw: string, rules: HostnameRules = {}): HostnameCheck {
  const input = String(raw ?? "").trim();
  if (!input) return { ok: false, error: "Enter your domain, for example shop.example.com." };
  if (/[\u0000-\u001f\u007f\s]/.test(input)) return { ok: false, error: "A domain cannot contain spaces or control characters." };
  if (/[/\\?#@]/.test(input) || input.includes("://")) return { ok: false, error: "Enter only the domain name, without https://, a path or an @." };
  if (input.includes(":")) return { ok: false, error: "Enter only the domain name. IP addresses and ports are not supported." };

  let host = input.toLowerCase().replace(/\.$/, "");
  if (IPV4_RE.test(host) || /^[\d.]+$/.test(host)) return { ok: false, error: "IP addresses cannot be used. Enter a domain name." };
  // International names are stored in their ASCII (punycode) form.
  if (/[^\x00-\x7f]/.test(host)) {
    try {
      const ascii = new URL(`http://${host}`).hostname;
      if (!ascii) return { ok: false, error: "That domain name is not valid." };
      host = ascii;
    } catch {
      return { ok: false, error: "That domain name is not valid." };
    }
  }
  if (host.length > 253) return { ok: false, error: "That domain is too long." };
  const labels = host.split(".");
  if (labels.length < 2) return { ok: false, error: "Enter a full domain such as shop.example.com." };

  for (const label of labels) {
    if (label.length === 0 || label.length > 63) return { ok: false, error: "Each part of the domain must be 1 to 63 characters." };
    if (!LABEL_RE.test(label)) return { ok: false, error: "Use only letters, numbers and hyphens, and do not start or end a part with a hyphen." };
    if (label.length >= 4 && label[2] === "-" && label[3] === "-" && !label.startsWith("xn--")) {
      return { ok: false, error: "That domain name is not valid." };
    }
    if (label.startsWith("xn--")) {
      const decoded = domainToUnicode(label);
      if (!decoded || decoded === label || decoded.startsWith("xn--")) return { ok: false, error: "That international domain name cannot be decoded, so it was not accepted." };
      const hasLatin = /[a-z]/.test(decoded);
      const hasLookalike = /[Ͱ-ϿЀ-ӿ]/.test(decoded);
      if (hasLatin && hasLookalike) return { ok: false, error: "A domain part that mixes alphabets (for example Latin and Cyrillic) is not accepted because it can imitate another site." };
    }
  }
  const tld = labels[labels.length - 1]!;
  if (BLOCKED_TLDS.has(tld)) return { ok: false, error: "That ending is reserved and cannot be used for a public store." };
  if (!/^[a-z]{2,}$/.test(tld) && !/^xn--[a-z0-9-]+$/.test(tld)) return { ok: false, error: "The domain must end in a real top-level name such as .com or .in." };

  const root = bareHost(rules.rootDomain);
  if (root && (host === root || host.endsWith(`.${root}`))) {
    return { ok: false, error: "That is the platform's own domain. Every store already has an address on it; enter your own domain." };
  }
  const app = bareHost(rules.appHost);
  if (app && host === app) return { ok: false, error: "That address belongs to the DigiTechzo app and cannot be used." };
  return { ok: true, hostname: host };
}

/** The www / non-www sibling of a hostname (`www.x.com` <-> `x.com`). */
export function wwwSibling(hostname: string): string {
  return hostname.startsWith("www.") ? hostname.slice(4) : `www.${hostname}`;
}

/** Host of a URL-ish string (APP_URL), or "". */
export function hostOfUrl(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Common multi-part public suffixes where "one label + suffix" is the registrable (apex) name. A small built-in
 * list, not the full Public Suffix List: it only decides which DNS advice to show, never what is accepted.
 */
const MULTI_PART_SUFFIXES = new Set([
  "co.in", "org.in", "net.in", "firm.in", "gen.in", "ind.in",
  "co.uk", "org.uk", "com.au", "net.au", "co.nz", "co.za", "com.br", "com.sg", "com.my", "co.jp",
]);

/** True for a root (apex) domain: `example.com`, `example.co.in`. False for `www.example.com`, `shop.example.co.in`. */
export function isApexHost(hostname: string): boolean {
  const labels = hostname.toLowerCase().replace(/\.$/, "").split(".");
  if (labels.length === 2) return true;
  return labels.length === 3 && MULTI_PART_SUFFIXES.has(labels.slice(1).join("."));
}

/** Unicode and punycode forms of a stored hostname, and whether any label is international. */
export function hostnameDisplay(hostname: string): { unicode: string; punycode: string; isIdn: boolean } {
  const punycode = hostname.toLowerCase();
  const unicode = domainToUnicode(punycode) || punycode;
  return { unicode, punycode, isIdn: unicode !== punycode };
}

/** One trailing dot (the DNS root) is not part of the name: `example.org.` is `example.org`. Lowercases too. */
export function normalizeRequestHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}
