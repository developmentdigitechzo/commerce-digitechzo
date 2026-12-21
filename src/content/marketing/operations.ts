import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const operations: MarketingPageContent = {
  meta: {
    path: "/operations",
    title: "Operations",
    description:
      "One order record and one stock ledger for your business. Online orders and stock are available today. In-store billing, invoices, stock audits and day closing are planned.",
  },
  hero: {
    eyebrow: "Unified operations",
    title: "One stock number, wherever you sell.",
    lead: "Orders and stock are kept in one place so the number on your screen is the number on your shelf. Online selling works today. In-store billing on the same records is planned.",
    visual: "stock",
    note: "Online orders and the stock ledger are available. Point of sale, bills and invoices are planned.",
  },
  blocks: [
    {
      kind: "split",
      eyebrow: "Stock",
      title: "A ledger, not a number someone typed over.",
      body: "Every change to stock is written as an entry: received, sold, released. The current quantity is the sum of those entries, so you can always see why it is what it is.",
      bullets: [
        { text: "Append-only stock ledger", status: CAP.stockLedger },
        { text: "Stock released once when an order is cancelled or an unpaid online order expires", status: CAP.orders },
        { text: "Low stock on the dashboard", status: CAP.dashboard },
      ],
      visual: "stock",
    },
    {
      kind: "split",
      eyebrow: "Orders",
      title: "Every order, one clear status.",
      body: "Move an order through its steps, record cash collected, cancel, or record a refund. Steps that are not allowed are refused by the server, so an order cannot end up in an impossible state.",
      bullets: [
        { text: "Order list, detail and status steps", status: CAP.orders },
        { text: "Cash on delivery tracking: payments to collect", status: CAP.cashOnDelivery },
        { text: "Staff see order counts without amounts", status: CAP.teamRoles },
      ],
      visual: "orders",
      reverse: true,
      tone: "muted",
    },
    {
      kind: "capabilities",
      eyebrow: "Shop floor",
      title: "In-store operations",
      intro: "These are planned on top of the same order and stock records. None of them can be used yet.",
      showLegend: true,
      groups: [
        {
          title: "Selling in a shop",
          icon: "billing",
          rows: [
            { name: "Point of sale billing", detail: "Bill a walk-in customer and lower stock from the same ledger.", status: CAP.pos },
            { name: "Bills and invoices", detail: "Printed or shared bills, and tax invoices.", status: CAP.invoices },
            { name: "Returns and exchanges", detail: "Take goods back and return them to stock.", status: CAP.returns },
          ],
        },
        {
          title: "Back office",
          icon: "inventory",
          rows: [
            { name: "Stock locations", detail: "Stock held per shop or warehouse.", status: CAP.stockAudit },
            { name: "Stock audit", detail: "Count stock and record differences.", status: CAP.stockAudit },
            { name: "Day closing", detail: "Close the day and reconcile cash.", status: CAP.dayClosing },
          ],
        },
        {
          title: "Available now",
          icon: "orders",
          rows: [
            { name: "Online orders", detail: "From cart to delivered, with cash on delivery.", status: CAP.orders },
            { name: "Stock ledger", detail: "One record of every movement.", status: CAP.stockLedger },
            { name: "Dashboard", detail: "Orders, value, payments to collect, low stock and best sellers.", status: CAP.dashboard },
          ],
        },
      ],
    },
    {
      kind: "faq",
      title: "Questions about operations",
      tone: "muted",
      items: [
        { q: "Can I bill customers in my shop today?", a: "Not yet. Point of sale, bills and invoices are planned." },
        { q: "Can two orders take the last item?", a: "Checkout is built to be safe against repeats, and stock changes go through the ledger. Behaviour under heavy load on a production database has not been measured yet." },
        { q: "Are tax invoices produced?", a: "No. Tax invoices are planned. Today you confirm your own shipping and tax review during setup." },
      ],
    },
  ],
};
