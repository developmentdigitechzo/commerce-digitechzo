import { z } from "zod";
import { cut } from "@/lib/cut";

/**
 * Transactional templates. Variables are validated before anything is queued, so user input can never
 * become markup or extra headers: output is plain text, and every free-text variable is a single line
 * without control characters. `secretVariables` hold links with one-time tokens; the outbox removes them
 * once the message is final.
 */
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v), "Must be a single line of text.");

const link = z
  .string()
  .max(600)
  .refine((v) => {
    try {
      const u = new URL(v);
      return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Must be an http(s) link.");

const dateText = line(40);

interface TemplateDef<S extends z.ZodType> {
  vars: S;
  secretVariables: readonly (keyof z.infer<S>)[];
  /** How long the message stays worth sending. */
  ttlMs: number;
  render(v: z.infer<S>): { subject: string; text: string };
}

function def<S extends z.ZodType>(d: TemplateDef<S>): TemplateDef<S> {
  return d;
}

const HOUR = 60 * 60 * 1000;

export const emailTemplates = {
  email_verify: def({
    vars: z.object({ recipientName: line(120), verifyUrl: link }).strict(),
    secretVariables: ["verifyUrl"],
    ttlMs: 48 * HOUR,
    render: (v) => ({
      subject: "Confirm your email address",
      text: [
        `Hi ${v.recipientName},`,
        "",
        "Please confirm your email address for DigiTechzo Commerce:",
        v.verifyUrl,
        "",
        "If you did not create this account, you can ignore this message.",
      ].join("\n"),
    }),
  }),
  password_reset: def({
    vars: z.object({ recipientName: line(120), resetUrl: link }).strict(),
    secretVariables: ["resetUrl"],
    ttlMs: 1 * HOUR,
    render: (v) => ({
      subject: "Reset your password",
      text: [
        `Hi ${v.recipientName},`,
        "",
        "Use this link to choose a new password. It works once and expires in 1 hour:",
        v.resetUrl,
        "",
        "If you did not ask for this, ignore this message. Your password stays the same.",
      ].join("\n"),
    }),
  }),
  password_changed: def({
    vars: z.object({ recipientName: line(120) }).strict(),
    secretVariables: [],
    ttlMs: 48 * HOUR,
    render: (v) => ({
      subject: "Your password was changed",
      text: [
        `Hi ${v.recipientName},`,
        "",
        "Your DigiTechzo Commerce password was just changed and all your sessions were signed out.",
        "If this was not you, reset your password again right away.",
      ].join("\n"),
    }),
  }),
  team_invite: def({
    vars: z
      .object({
        inviterName: line(120),
        organizationName: line(120),
        roleLabel: line(40),
        acceptUrl: link,
        expiresOn: dateText,
      })
      .strict(),
    secretVariables: ["acceptUrl"],
    ttlMs: 7 * 24 * HOUR,
    render: (v) => ({
      subject: `${v.inviterName} invited you to ${v.organizationName}`,
      text: [
        `${v.inviterName} invited you to join "${v.organizationName}" on DigiTechzo Commerce as ${v.roleLabel}.`,
        "",
        "Open this link to accept (it works once):",
        v.acceptUrl,
        "",
        `The invitation expires on ${v.expiresOn}.`,
        "If you were not expecting it, you can ignore this message.",
      ].join("\n"),
    }),
  }),
  /* Buyer (shopper) accounts of one store. The store name is the sender context; links point at that store. */
  buyer_email_verify: def({
    vars: z.object({ recipientName: line(120), storeName: line(120), verifyUrl: link }).strict(),
    secretVariables: ["verifyUrl"],
    ttlMs: 48 * HOUR,
    render: (v) => ({
      subject: `Confirm your email for ${v.storeName}`,
      text: [
        `Hi ${v.recipientName},`,
        "",
        `Open this link and enter your password to finish creating your account at ${v.storeName}:`,
        v.verifyUrl,
        "",
        "The link works once and expires in 48 hours. If you did not ask for an account, ignore this message.",
      ].join("\n"),
    }),
  }),
  buyer_password_reset: def({
    vars: z.object({ recipientName: line(120), storeName: line(120), resetUrl: link }).strict(),
    secretVariables: ["resetUrl"],
    ttlMs: 1 * HOUR,
    render: (v) => ({
      subject: `Reset your ${v.storeName} password`,
      text: [
        `Hi ${v.recipientName},`,
        "",
        `Use this link to choose a new password for your account at ${v.storeName}. It works once and expires in 1 hour:`,
        v.resetUrl,
        "",
        "If you did not ask for this, ignore this message. Your password stays the same.",
      ].join("\n"),
    }),
  }),
  buyer_password_changed: def({
    vars: z.object({ recipientName: line(120), storeName: line(120) }).strict(),
    secretVariables: [],
    ttlMs: 48 * HOUR,
    render: (v) => ({
      subject: `Your ${v.storeName} password was changed`,
      text: [`Hi ${v.recipientName},`, "", `The password of your account at ${v.storeName} was just changed and other devices were signed out.`, "If this was not you, reset your password right away."].join("\n"),
    }),
  }),
  buyer_account_exists: def({
    vars: z.object({ recipientName: line(120), storeName: line(120), signInUrl: link }).strict(),
    secretVariables: [],
    ttlMs: 24 * HOUR,
    render: (v) => ({
      subject: `You already have an account at ${v.storeName}`,
      text: [
        `Hi ${v.recipientName},`,
        "",
        `Someone (probably you) tried to create an account at ${v.storeName} with this email address, but one already exists.`,
        "Sign in here, or use \"Forgot password\" on that page:",
        v.signInUrl,
        "",
        "If this was not you, nothing has changed and you can ignore this message.",
      ].join("\n"),
    }),
  }),
  /* Order emails for shoppers. Sent in the store's name; DigiTechzo adds no marketing. */
  order_placed: def({
    vars: z.object({ storeName: line(120), recipientName: line(120), orderNumber: line(12), totalText: line(40), paymentText: line(120), orderUrl: link }).strict(),
    secretVariables: ["orderUrl"],
    ttlMs: 72 * HOUR,
    render: (v) => ({
      subject: `${v.storeName}: we received your order #${v.orderNumber}`,
      text: [
        `Hi ${v.recipientName},`,
        "",
        `${v.storeName} received your order #${v.orderNumber}.`,
        `Total: ${v.totalText}`,
        `Payment: ${v.paymentText}`,
        "",
        "Your private order page (status, tracking, invoice and returns):",
        v.orderUrl,
        "",
        "Anyone with this link can see the order, so keep it to yourself.",
      ].join("\n"),
    }),
  }),
  order_shipped: def({
    vars: z.object({ storeName: line(120), recipientName: line(120), orderNumber: line(12), carrierText: line(300), trackingUrl: link.optional(), pickup: z.literal("yes").optional() }).strict(),
    secretVariables: [],
    ttlMs: 72 * HOUR,
    render: (v) => ({
      subject: `${v.storeName}: order #${v.orderNumber} ${v.pickup ? "is ready to collect" : "has shipped"}`,
      text: [
        `Hi ${v.recipientName},`,
        "",
        v.pickup ? `Your order #${v.orderNumber} at ${v.storeName} is ready to collect.` : `${v.storeName} has shipped your order #${v.orderNumber}.`,
        v.carrierText,
        ...(v.trackingUrl ? ["Track it here:", v.trackingUrl] : []),
        "",
        "You can also open the private order link from your order confirmation email.",
      ].join("\n"),
    }),
  }),
  order_delivered: def({
    vars: z.object({ storeName: line(120), recipientName: line(120), orderNumber: line(12), returnsText: line(200), pickup: z.literal("yes").optional() }).strict(),
    secretVariables: [],
    ttlMs: 72 * HOUR,
    render: (v) => ({
      subject: `${v.storeName}: order #${v.orderNumber} was ${v.pickup ? "collected" : "delivered"}`,
      text: [`Hi ${v.recipientName},`, "", `${v.storeName} marked your order #${v.orderNumber} as ${v.pickup ? "collected" : "delivered"}.`, v.returnsText].join("\n"),
    }),
  }),
  order_refunded: def({
    vars: z.object({ storeName: line(120), recipientName: line(120), orderNumber: line(12), amountText: line(40), howText: line(240) }).strict(),
    secretVariables: [],
    ttlMs: 72 * HOUR,
    render: (v) => ({
      subject: `${v.storeName}: refund for order #${v.orderNumber}`,
      text: [`Hi ${v.recipientName},`, "", `${v.storeName} recorded a refund of ${v.amountText} for order #${v.orderNumber}.`, v.howText].join("\n"),
    }),
  }),
} as const;

export type EmailTemplateId = keyof typeof emailTemplates;

export function isTemplateId(id: string): id is EmailTemplateId {
  return Object.prototype.hasOwnProperty.call(emailTemplates, id);
}

export type EmailVariables<T extends EmailTemplateId> = z.input<(typeof emailTemplates)[T]["vars"]>;

/** Makes arbitrary stored text (a name) safe for a template variable: one line, bounded, never empty. */
export function oneLine(value: string, fallback = "there", max = 120): string {
  const v = cut(value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim(), max).trim();
  return v || fallback;
}
