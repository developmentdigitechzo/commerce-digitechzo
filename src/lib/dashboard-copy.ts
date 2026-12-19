/**
 * Dashboard and usage wording in one place so a Tamil catalogue can replace it later without touching
 * components (CLAUDE.md: strings must have room to grow about 40 percent). English only today.
 */
export const T = {
  dashboard: "Dashboard",
  overview: "Overview",
  range: "Date range",
  rangeLabel: (n: number) => `Last ${n} days`,
  today: "Today",
  last7: "Last 7 days",
  last30: "Last 30 days",
  orders: "Orders",
  orderValue: "Order value",
  paid: "Paid",
  avgOrder: "Average order",
  ordersPerDay: "Orders per day",
  ordersByStatus: "Orders by status",
  topProducts: "Best sellers",
  topProductsHint: "By units sold in the selected range, cancelled orders excluded.",
  recentOrders: "Recent orders",
  stockAttention: "Stock needing attention",
  payments: "Payments still to collect",
  setup: "Setup progress",
  eventIntake: "Website events received",
  noDataYet: "No data yet",
  noOrdersTitle: "No orders yet",
  noOrdersBody: "Orders appear here as soon as a customer checks out. Numbers come only from saved orders.",
  noOrdersInRange: "No orders in this range.",
  definitions:
    "Orders exclude cancelled orders. Order value is the order total including shipping and tax. Paid means cash collected or a verified payment. Amounts are never added across currencies.",
  partialDay: (tz: string) => `Today is a partial day in the store time zone (${tz}). Days start at local midnight.`,
  connectedNoOrders: "Orders from connected websites are not processed yet. Events are stored and counted below, nothing more.",
  usage: "Usage",
  noLimit: "No limit set by platform",
  notMeasured: "Not measured",
  usageNote: "Limits only warn you. Your store keeps taking orders and nothing is switched off at a limit.",
} as const;
