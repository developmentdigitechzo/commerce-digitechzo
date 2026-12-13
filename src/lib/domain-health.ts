/**
 * Single source of truth for how a custom domain is described to the merchant (pure).
 * "Live" is reserved for DNS verified AND SSL active. DNS verification alone is never called live.
 */
import type { DnsStatus, SslStatus } from "@/server/db/schema-domains";
import type { StatusIcon, StatusMeta, Tone } from "./status";

export interface DomainHealth {
  label: string;
  tone: Tone;
  nextStep: string;
}

export const SSL_NOT_VERIFIED_COPY = "SSL is issued by the hosting provider; not verified yet.";

/** Shown wherever a verified domain is chosen as the main address but its certificate is not confirmed. */
export const MAIN_ADDRESS_AFTER_CERTIFICATE_COPY = "Your own address becomes the main address after its certificate is confirmed.";

/** `expired` only ever applies to a claim that was never verified; a downgraded domain that was proven once can be re-checked. */
export function domainHealth(d: { dnsStatus: DnsStatus; sslStatus: SslStatus; expired?: boolean; lastVerifiedAt?: Date | null }): DomainHealth {
  if (d.expired && d.dnsStatus !== "verified" && !d.lastVerifiedAt) {
    return { label: "Expired, add again", tone: "neutral", nextStep: "Ownership was not proven within 14 days, so this request expired. Add the domain again below to get a new record." };
  }
  switch (d.dnsStatus) {
    case "not_checked":
      return { label: "DNS not checked", tone: "neutral", nextStep: "Add the DNS records shown below at your domain provider, then choose “Check DNS”." };
    case "pending":
      return { label: "Waiting for DNS", tone: "warning", nextStep: "We could not find the ownership record yet. DNS changes can take time to spread; check again later." };
    case "failed":
      return { label: "DNS check failed", tone: "danger", nextStep: "A record was found but it does not match. Copy the value shown below exactly, replace the old record, then check again." };
    case "verified":
      break;
  }
  switch (d.sslStatus) {
    case "active":
      return { label: "Live", tone: "success", nextStep: "Nothing to do. Your domain is verified and has a working certificate." };
    case "failed":
      return { label: "Certificate problem", tone: "danger", nextStep: "The hosting provider could not issue a certificate. Check that the domain points to the address shown below." };
    case "pending":
      return { label: "DNS verified, SSL pending", tone: "warning", nextStep: "Ownership is verified. The certificate is still being issued by the hosting provider." };
    case "not_started":
    case "unknown":
      return { label: "DNS verified, SSL not confirmed", tone: "warning", nextStep: SSL_NOT_VERIFIED_COPY };
  }
}

const TONE_ICON: Record<Tone, StatusIcon> = { neutral: "circle", info: "dot", progress: "spinner", success: "check", warning: "clock", danger: "alert" };

/** Adapts a health result to the shared status badge vocabulary (src/lib/status.ts). */
export function domainStatusMeta(d: { dnsStatus: DnsStatus; sslStatus: SslStatus; expired?: boolean; lastVerifiedAt?: Date | null }): StatusMeta {
  const h = domainHealth(d);
  return { label: h.label, tone: h.tone, icon: TONE_ICON[h.tone], hint: h.nextStep };
}
