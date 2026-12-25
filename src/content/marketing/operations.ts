import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const operations: MarketingPageContent = {
  meta: {
    path: "/operations",
    title: "Operations",
    description:
      "One order record and one stock ledger for your business. Online orders, counter billing, invoices, returns, stock audits and day closing all use the same records.",
  },
  hero: {
    eyebrow: "Unified operations",
    title: "One stock number, wherever you sell.",
    lead: "Orders and stock are kept in one place so the number on your screen is the number on your shelf. Online selling and counter billing in your shop both use the same records.",
    visual: "stock",
    note: "Payments at the counter are recorded, not processed. You take cash, card or UPI on your own machine. Stock per location is planned.",
  },
  blocks: [
    {
      kind: "split",
      eyebrow: "Stock",
      title: "A ledger, not a number someone typed over.",
      body: "Every change to stock is written as an entry: received, sold, released, counted. The current quantity is the sum of those entries, so you can always see why it is what it is.",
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
      intro: "These work on the same order and stock records as your online store.",
      showLegend: true,
      groups: [
        {
          title: "Selling in a shop",
          icon: "billing",
          rows: [
            { name: "Counter billing", detail: "Bill a walk-in customer and lower stock from the same ledger. It needs an internet connection.", status: CAP.pos },
            { name: "Bills and invoices", detail: "Printable bills, and invoices with your tax breakdown and a running number.", status: CAP.invoices },
            { name: "Returns and exchanges", detail: "Take goods back, return them to stock and record the refund. You send the money yourself.", status: CAP.returns },
          ],
        },
        {
          title: "Back office",
          icon: "inventory",
          rows: [
            { name: "Stock audit", detail: "Count stock, review the differences and apply them once.", status: CAP.stockAudit },
            { name: "Day closing", detail: "Enter the counted cash and see the difference. A closed day cannot be changed.", status: CAP.dayClosing },
            { name: "Stock locations", detail: "Stock held per shop or warehouse. Today each store has one stock number.", status: CAP.stockLocations },
          ],
        },
        {
          title: "Online and overview",
          icon: "orders",
          rows: [
            { name: "Online orders", detail: "From cart to delivered, with cash on delivery.", status: CAP.orders },
            { name: "Stock ledger", detail: "One record of every movement.", status: CAP.stockLedger },
            { name: "Dashboard and reports", detail: "Orders, value, payments to collect, low stock, and reports you can download.", status: CAP.reports },
          ],
        },
      ],
    },
    {
      kind: "faq",
      title: "Questions about operations",
      tone: "muted",
      items: [
        { q: "Can I bill customers in my shop today?", a: "Yes. Counter billing lowers the same stock as your online orders and gives a printable bill. It records how the customer paid. It does not process card or UPI payments." },
        { q: "Can two orders take the last item?", a: "Checkout is built to be safe against repeats, and stock changes go through the ledger. Behaviour under heavy load on a production database has not been measured yet." },
        { q: "Are tax invoices produced?", a: "Yes. An invoice number is issued when an order ships or a counter bill is made, with the tax rates you entered. The layout has not been reviewed by a tax professional, and nothing is filed with a tax office." },
      ],
    },
  ],
};
