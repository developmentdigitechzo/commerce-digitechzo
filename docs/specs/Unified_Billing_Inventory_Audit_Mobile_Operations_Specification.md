**DIGITECHZO COMMERCE**

Business Operations, Unified Billing,  
Inventory & Audit Experience

*Product Requirements & Implementation Strategy*

**A mobile-first commerce operating platform — not just a website builder**

Version 1.0 \| 13 December 2026

# 1. Executive product direction

DigiTechzo Commerce must solve real, recurring merchant operating problems. The product should not be positioned or designed as a conventional website builder with a few extra dashboard features. It should provide one practical operating workspace for a merchant's online store, physical/offline sales, billing, inventory, payment records, product catalogue, reporting and audit preparation.

The central operating promise is: manage online and offline commerce from one connected system, with reliable stock, simple billing, clear transaction records and reports that a merchant or accountant can understand.

## Core product principles

- One source of truth for products, stock movements, orders, invoices and payment records.

- Online and offline sales must update the same inventory ledger, subject to explicit reservation and reconciliation rules.

- Simple daily operations first: create bill, collect payment, record sale, update stock, find transaction, export report.

- Mobile-first usability for owners and staff with different levels of digital literacy.

- Industry templates configure relevant product fields and workflows without fragmenting the shared platform.

- Marketplace product catalogue visibility is in scope now; marketplace order/sales synchronization is explicitly out of scope for the initial release.

- Reports must be traceable to underlying transactions and exportable for accountants/auditors.

# 2. Product scope and boundaries

| **Capability**                 | **Initial scope**                                                                                                      | **Explicit boundary / later consideration**                                                                  |
|--------------------------------|------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------|
| Online commerce                | Native storefront, product catalogue, cart/checkout, online orders and payments.                                       | Keep existing project scope and architecture; do not rebuild.                                                |
| Offline/POS sales              | Create in-person sales, bills/receipts, payment records and stock deductions.                                          | Hardware integrations such as barcode scanners/printers can be phased and validated.                         |
| Unified inventory              | One stock ledger for online and offline channels, reservations, adjustments and transfers.                             | Do not treat a simple editable stock number as sufficient inventory control.                                 |
| Invoices and billing           | Invoice/receipt generation, numbering, tax fields/configuration, payment status and downloadable documents.            | Tax compliance must be validated for target jurisdictions; do not claim statutory compliance without review. |
| Marketplace catalogue register | Record products listed on Amazon, Flipkart and other marketplaces; store listing references and status for visibility. | Do not import marketplace orders, revenue or settlement data in this initial scope.                          |
| Audit and exports              | Date-filtered transaction, invoice, payment, refund and stock reports with CSV/XLSX/PDF export where supported.        | Direct accounting integrations and marketplace settlement reconciliation can be later phases.                |
| AI and advanced intelligence   | Future assistance for insights and exception explanations through the existing managed AI gateway.                     | Do not make core billing, stock or audit correctness dependent on AI.                                        |

# 3. Unified commerce operations model

The platform must treat sales channel as an attribute of a transaction, not as a separate disconnected business. A merchant may sell through the DigiTechzo storefront and through a physical shop. Both channels must use the same product identity and inventory ledger.

| **Object**          | **Required behaviour**                                                                                                                                               |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Product / SKU       | One canonical product record with SKU, variants, tax classification/configuration, selling price, cost fields where enabled, unit of measure and channel visibility. |
| Inventory item      | Track stock by store/location and SKU/variant. Show on-hand, reserved, available, incoming and damaged/quarantined quantities where relevant.                        |
| Sales channel       | Identify Online Store, POS/Offline, Manual/Admin Sale and future channel types. Channel is recorded on every order/sale.                                             |
| Order / Sale        | Use a consistent transaction model with channel-specific capture details but shared customer, line-item, tax, discount, stock and payment references.                |
| Payment transaction | Track payment method, amount, currency, status, provider/reference, received/refunded amounts and timestamps.                                                        |
| Invoice / receipt   | Link to the originating order/sale and payment records; maintain numbering, status, issue date and downloadable document.                                            |
| Stock movement      | Every sale, return, cancellation, receipt, adjustment and transfer produces an auditable stock movement where applicable.                                            |

# 4. Unified inventory management — mandatory workflow

## 4.1 Stock states and calculations

Avoid a single stock quantity field as the only source of truth. At minimum, distinguish:

| **Metric**            | **Meaning**                                                                        |
|-----------------------|------------------------------------------------------------------------------------|
| On-hand               | Physical quantity currently recorded at a location.                                |
| Reserved              | Quantity committed to unpaid/confirmed online orders according to merchant policy. |
| Available             | Quantity available to promise/sell after reservations and configured exclusions.   |
| Incoming              | Quantity expected from purchase orders or transfers; not sellable until received.  |
| Damaged / quarantined | Quantity excluded from normal sale pending inspection or disposition.              |

Conceptual calculation: Available = On-hand − Reserved − Damaged/Quarantined − other configured non-sellable quantities. The actual calculation must be consistent with the reservation model and must not double-count stock.

## 4.2 Online sale workflow

1.  Customer places an online order.

2.  System validates current available stock and applies the configured reservation policy.

3.  Payment status and order status are recorded independently.

4.  On successful confirmation/fulfilment policy checkpoint, the stock ledger records the appropriate deduction/commitment.

5.  Cancellation, failed payment expiry or refund follows explicit stock release/restock rules; refund must not automatically imply stock is sellable if goods are not physically returned.

6.  All events retain order ID, SKU/variant, location, quantity, actor/system source and timestamp.

## 4.3 Offline/POS sale workflow

7.  Staff opens POS on mobile/tablet/desktop and selects products or scans/searches SKU.

8.  System shows price, available quantity, applicable tax/discount and variant information.

9.  Staff confirms quantity and payment method (cash, UPI, card, other configured method, split payment if supported).

10. Sale is completed and invoice/receipt is generated.

11. Inventory ledger records the sale deduction immediately and updates availability for the online store.

12. Transaction appears in daily sales, payment and audit reports with channel = POS/Offline.

## 4.4 Returns, exchanges and corrections

- A return must create a return record linked to the original sale and line items.

- Restock only after the merchant confirms receipt and condition, or according to an explicit industry policy.

- Refund and stock-restock are separate actions and separate records.

- Voids, invoice corrections and stock adjustments require role permissions and reason codes.

- Never erase the original sale or payment record; use reversal/credit-note/adjustment entries with audit history.

# 5. Easy billing and invoicing experience

Billing is a core daily workflow and must be fast enough for a busy shop counter. Avoid forcing staff through a long admin form for a simple sale.

## 5.1 POS/billing screen

- Large product search, category shortcuts and barcode input support where available.

- Tap-to-add product tiles with clear product image/name/price/available stock.

- Fast quantity adjustment, variant selection, line discount and permitted bill-level discount.

- Customer selection optional for walk-in sales; allow a simple walk-in customer flow without inventing customer identity.

- Clear subtotal, discounts, tax, delivery/other charges if relevant, total and amount due.

- Payment method selection; split/tender support can be a later validated capability.

- Complete sale button with confirmation and immediate receipt/invoice access.

- Prominent success state and clear next actions: new bill, print/share/download receipt.

## 5.2 Invoice/receipt requirements

| **Field / behaviour** | **Requirement**                                                                                      |
|-----------------------|------------------------------------------------------------------------------------------------------|
| Document identity     | Unique invoice/receipt number using configurable series and store/fiscal settings.                   |
| Merchant details      | Legal/display name, address, contact and configured tax identifiers.                                 |
| Customer details      | Optional for walk-in; required fields depend on merchant rules and local law.                        |
| Line items            | Product/SKU/variant, quantity, unit price, discount and line total.                                  |
| Totals                | Subtotal, discount, tax breakdown, shipping/other charges and grand total.                           |
| Payment               | Paid, partially paid, unpaid, refunded or other supported state; payment method and reference.       |
| Document lifecycle    | Draft/issued/voided/credited states as appropriate; issued records are not silently overwritten.     |
| Delivery              | Download PDF; print/share where device and browser support it; resend copy from transaction history. |

## 5.3 Invoice safeguards

- Invoice numbering must be unique within its defined scope and resilient to concurrent sales.

- Issued invoice content must be immutable; corrections must create a traceable correction/credit document.

- Tax rates and tax treatment must be configurable and reviewed for each market; never hardcode tax assumptions globally.

- Store timezone, currency, rounding rules and invoice date must be consistent.

- Payment received is not the same as invoice issued; keep invoice and payment statuses distinct.

# 6. Unified sales dashboard

The merchant home screen should immediately answer: How much did I sell today? How many orders/bills? How much money was collected? What stock is low? What needs attention?

| **Dashboard metric** | **Definition / filter**                                                                      |
|----------------------|----------------------------------------------------------------------------------------------|
| Today's gross sales  | Sum of completed sale line totals before configured deductions, with clear inclusion rules.  |
| Net sales            | Gross sales less discounts, returns and cancellations according to a documented calculation. |
| Online sales         | Sales where channel = Online Store.                                                          |
| Offline sales        | Sales where channel = POS/Offline.                                                           |
| Orders / bills       | Count by channel and status; do not mix unpaid carts with completed sales.                   |
| Payments collected   | Successful payment transactions grouped by method and date.                                  |
| Outstanding / unpaid | Amounts due on valid invoices/orders, shown separately from collected cash.                  |
| Low-stock products   | SKUs below merchant-defined threshold; show location and variant.                            |
| Returns/refunds      | Counts and amounts, separate from sales and stock restock.                                   |

Every dashboard metric must open a filtered detail view. The user must be able to trace a summary number back to the exact transactions included in it.

# 7. Audit-ready transaction centre and exports

The user pain point is not merely 'download a report'. Merchants need to give their accountant or audit team a reliable, date-specific, understandable transaction pack.

## 7.1 Date and period filters

- Today, yesterday, this week, last week, this month, last month, this financial year (only where configured), and custom date range.

- Date range must use the merchant/store timezone and show the exact start/end dates in the report.

- Filter by transaction date, payment date, invoice date or refund date; label the selected date basis clearly.

- Additional filters: sales channel, payment method, transaction status, invoice status, location, staff/cashier, customer, order/invoice number and amount range.

## 7.2 Exportable reports

| **Report / export**        | **Minimum columns or content**                                                                                                |
|----------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| Sales transaction register | Transaction ID, date/time, channel, order/invoice number, customer (if recorded), subtotal, discount, tax, total, status.     |
| Payment register           | Payment ID, date/time, linked order/invoice, method, amount, provider/reference, status, refund linkage.                      |
| Invoice register           | Invoice number, issue date, customer, taxable value/tax breakdown where configured, total, paid/due amount, status.           |
| Refund and return register | Return/refund ID, original transaction, date, reason, item/quantity, refund amount, stock disposition, status.                |
| Stock movement register    | Movement ID, SKU/variant, location, movement type, quantity in/out, reference, actor, reason, timestamp.                      |
| Daily closing summary      | Opening cash if recorded, cash sales/collections, other payment methods, refunds, cash adjustments and expected closing cash. |
| Audit activity log         | Actor, action, entity, before/after summary where appropriate, reason, timestamp, source and trace/reference ID.              |

## 7.3 Export formats and experience

- CSV for broad compatibility and accountant workflows.

- XLSX for filtered analysis and spreadsheet users.

- PDF for a readable, shareable period summary or audit pack.

- Large exports should run asynchronously with progress, secure download links and expiry.

- Every export should record who generated it, when, selected filters, date basis, timezone and file format.

- Show row count and totals in the preview before export.

- Use role permissions for sensitive customer/payment exports and log the export event.

- Provide a consolidated 'Audit Pack' option for a selected date range: transaction register, payment register, invoice register, refunds and stock movement report.

## 7.4 Reconciliation and audit integrity

- Payment status must distinguish initiated, pending, successful, failed, partially refunded and refunded where supported.

- Do not label an order as paid solely because the customer reached a success page; use verified payment provider events or trusted offline collection entry.

- Reconcile payment references with orders and invoices; flag unmatched, duplicate or amount-mismatched records.

- Never overwrite payment history. Corrections must be additive, traceable entries.

- Daily cash closing can compare expected cash with staff-entered counted cash and record variance with reason and approver.

# 8. Marketplace product visibility — phase 1 scope only

Merchants have products listed on Amazon, Flipkart and other marketplaces and want those products represented in DigiTechzo Commerce. The immediate requirement is a central product/listing visibility register, not marketplace sales integration.

## 8.1 What to build now

- Allow merchant to mark a product as listed on Amazon, Flipkart or another marketplace.

- Store marketplace name, listing URL, seller SKU/listing ID if known, marketplace category, listing status and last manually verified date.

- Link the marketplace listing to the canonical DigiTechzo product/SKU where possible.

- Allow multiple marketplace listings to map to one product/variant, with clear mapping validation.

- Show listing presence/status in a product-level channel visibility panel.

- Allow manual status updates such as Draft, Listed, Paused, Delisted, Needs Review; status definitions must be documented.

- Provide filters to find products missing a marketplace listing or needing review.

## 8.2 Explicitly out of scope now

- Do not fetch or synchronize Amazon/Flipkart orders or sales.

- Do not calculate marketplace revenue or combine it with DigiTechzo online/offline sales.

- Do not claim real-time listing status unless a verified integration exists.

- Do not collect marketplace credentials in the first release.

Keep the data model integration-ready, but label listing status as merchant-entered/manual until a verified marketplace API integration is separately approved and implemented.

# 9. Mobile-first, low-friction UX for every skill level

The interface must work for owners and staff who may have limited reading, typing or software experience. 'Simple' must not mean visually cheap or feature-poor. The product should feel premium, calm, clear and predictable.

## 9.1 UX rules

- Mobile-first responsive layouts; the most common tasks must work comfortably on a phone without horizontal scrolling.

- Use familiar words: Sell, New Bill, Products, Stock, Orders, Payments, Reports. Avoid internal technical labels in merchant-facing screens.

- One primary action per screen; progressive disclosure for advanced settings.

- Large touch targets, readable typography, strong contrast and clear spacing.

- Use icons with text labels; never rely on icons or colour alone to communicate meaning.

- Use numeric keypad input for quantity, price and amount fields where appropriate.

- Keep frequent tasks short: create a bill, find an invoice, check stock, record an expense/adjustment, export a report.

- Support Tamil and English interface content as an extensible localisation capability; do not mix languages inconsistently within a screen.

- Use plain-language validation messages with a clear recovery action.

- Provide undo/confirmation for risky actions; require reason and permission for voids, refunds and stock adjustments.

- Use empty states that explain the next step, not blank tables.

- Show loading, saved, pending, failed and offline states honestly; never show false success.

## 9.2 Suggested mobile navigation

| **Primary navigation** | **Key tasks**                                                              |
|------------------------|----------------------------------------------------------------------------|
| Home                   | Today’s sales, quick actions, low stock and pending tasks.                 |
| Sell                   | POS billing, cart, payment collection, receipt.                            |
| Orders                 | Online orders, offline sales history, fulfilment and returns.              |
| Products               | Catalogue, variants, marketplace listing visibility.                       |
| Stock                  | Available stock, movements, adjustments and locations.                     |
| Reports                | Sales, payments, invoices, audit exports and daily closing.                |
| More / Settings        | Customers, staff, integrations, tax/invoice settings, store configuration. |

## 9.3 Accessibility and assisted use

- Offer optional guided setup and contextual help; do not force tutorials on experienced users.

- Use consistent field order and terminology across mobile and desktop.

- Where feasible, support camera-based barcode scanning; make manual search equally usable.

- Design for intermittent network conditions: show unsynced/pending status and avoid silently losing a bill.

- Do not promise offline POS until safe local persistence, conflict handling and payment limitations have been engineered and tested.

# 10. Roles and permissions

| **Role**              | **Typical access**                                                                                                       |
|-----------------------|--------------------------------------------------------------------------------------------------------------------------|
| Owner / Admin         | All store operations, settings, staff, reports, exports, approvals and integrations.                                     |
| Manager               | Sales, stock, returns, staff operational tasks and approved reports; restricted settings.                                |
| Cashier / Sales staff | Create bills, collect permitted payments, view limited product availability and own shift transactions.                  |
| Inventory staff       | Receive, count, transfer and adjust stock within assigned locations and permission limits.                               |
| Accountant / Auditor  | Read-only invoices, payments, transaction registers and approved exports; no sale edits or stock adjustments by default. |

All access must be scoped to tenant, store and location. Sensitive exports, refunds, voids, invoice corrections and stock adjustments require explicit permissions and audit logs.

# 11. Industry-template interaction

The 25 industry templates should enrich the shared operations platform, not replace it. Every industry gets the same dependable core: Sell, Orders, Products, Stock, Payments, Reports and Audit. The selected template adds relevant fields and workflows.

| **Industry examples** | **Template-specific additions to shared core**                                                |
|-----------------------|-----------------------------------------------------------------------------------------------|
| Apparel               | Size/colour variant matrix, size-level stock, exchange flow.                                  |
| Cosmetics             | Shade/finish variants, bundles, batch/expiry where relevant.                                  |
| Herbal / supplements  | Batch/lot, expiry, FEFO rules where appropriate, claim review fields.                         |
| Food / grocery        | Perishable stock, expiry, variable weight or delivery slots where needed.                     |
| Electronics           | Serial number, warranty, model compatibility.                                                 |
| Jewellery             | Material/purity attributes where relevant, certificate attachment, high-value order controls. |
| B2B / industrial      | MOQ, unit of measure, quotation, customer-specific price lists.                               |

A POS sale must use the same industry-specific product variants and validation rules as an online order. For example, an apparel cashier must select size and colour; a batch-controlled item may require batch selection.

# 12. Data integrity, architecture and integration principles

- Extend existing architecture after repository inspection; do not create parallel billing, order or stock systems if equivalent modules already exist.

- Use one canonical product/SKU identity across online store, POS and marketplace listing references.

- Use append-only or auditable stock and payment ledgers; current balances may be cached projections but must be reconstructable.

- Use idempotency for payment webhooks, order events, POS completion and stock movements.

- Keep sales, invoice, payment, refund and stock statuses separate but linked.

- Record tenant/store/location scope server-side; never trust client-supplied IDs for authorization.

- Ensure background exports and scheduled reports are tenant-scoped and permission-checked.

- Use currency precision, rounding and timezone rules consistently.

- Provide database indexes and pagination for transaction history and large exports.

- Retain event IDs, trace IDs and external references to investigate discrepancies.

# 13. Reports and merchant insights beyond basic totals

| **Insight**                        | **Why it matters**                                                 |
|------------------------------------|--------------------------------------------------------------------|
| Online vs offline sales comparison | Shows which channel contributes sales and how channel mix changes. |
| Sales by product / variant         | Identifies best sellers and slow-moving variants.                  |
| Gross sales vs net sales           | Prevents discounts/returns from being hidden in a single number.   |
| Payment method summary             | Helps reconcile cash, UPI, card and online gateway collections.    |
| Low-stock and stock-out report     | Helps avoid lost sales and urgent replenishment.                   |
| Inventory ageing / near-expiry     | Supports better stock rotation for applicable industries.          |
| Returns and refund reasons         | Reveals product or fulfilment problems.                            |
| Cashier / location performance     | Supports store operations and daily closing.                       |
| Unpaid / partially paid invoices   | Shows outstanding collections separately from revenue.             |
| Marketplace listing coverage       | Shows product presence, not marketplace sales.                     |

# 14. Recommended phased delivery

| **Phase**                          | **Build / validate**                                                                         | **Exit criteria**                                                              |
|------------------------------------|----------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| A — Audit existing build           | Map current billing, order, product, inventory, payment, report and UI modules to this spec. | No duplicate systems; clear gap map and migration impact.                      |
| B — Unified data foundation        | Canonical SKU, channel, sale/order, payment, invoice and stock movement links.               | Online and POS transactions can be traced to shared product and stock records. |
| C — Core POS + invoices            | Fast mobile billing, payment recording, receipt/invoice, sale history.                       | A cashier can complete and retrieve a valid test sale on a phone.              |
| D — Unified inventory              | Online reservation, POS deduction, returns, adjustment and location rules.                   | No overselling in tested concurrent scenarios; all stock movements traceable.  |
| E — Audit centre                   | Date filters, transaction/payment/invoice/refund/stock reports and exports.                  | Accountant can produce a period pack and trace totals to transactions.         |
| F — Marketplace catalogue register | Manual listing presence, URL/ID, product mapping and status.                                 | Merchant can see which products are listed without marketplace sales sync.     |
| G — UX refinement                  | Mobile usability, language, accessibility, guided onboarding and user testing.               | New users complete key tasks with minimal assistance.                          |
| H — Industry expansion             | Apply industry-specific schemas and workflows to shared POS/inventory/reporting.             | Industry templates use the same tested core without separate forks.            |

# 15. Acceptance tests — must pass before release

- An online order for the last available unit reserves or consumes stock according to the configured policy; a simultaneous POS sale cannot silently oversell it.

- A completed POS sale reduces the same available stock used by the online storefront.

- A failed or expired online payment releases reservation only according to the configured order/payment policy.

- A refund does not automatically restock goods unless the return/inspection policy confirms the item is sellable.

- A cashier can create a bill, collect a supported payment method and retrieve the receipt on a mobile device.

- Invoice numbers remain unique during concurrent sales.

- An issued invoice cannot be silently edited; corrections preserve history.

- A weekly payment export shows only transactions within the selected date basis, timezone and filters.

- Export totals reconcile to the transaction rows and clearly distinguish sales, payments, refunds and outstanding amounts.

- An auditor role can export permitted records but cannot edit sales, issue refunds or change stock.

- A marketplace listing can be linked to a canonical product, but the system does not show marketplace sales as synchronized data.

- All exports, adjustments, refunds and invoice corrections are tenant-scoped and audit logged.

- Network failure during a POS action never produces a false completed sale or duplicate bill; recovery behaviour is explicit.

- Key merchant workflows are usable on a common mobile screen size with readable labels and accessible touch targets.

# 16. Key product metrics

- Time to complete a standard POS bill.

- Time to find and download an invoice.

- Time to generate a weekly/monthly audit pack.

- Percentage of merchants actively using both online and offline sales.

- Inventory discrepancy rate and oversell incidents.

- Payment reconciliation exception rate.

- Daily/weekly active merchant operators.

- Percentage of merchants who publish a store and complete a first online or POS sale.

- Support requests per 100 bills and per 100 stock movements.

- Mobile task completion and error rate by user role.

# 17. Claude Code instructions — mid-development integration

This specification is an additional requirement for the already-running DigiTechzo Commerce development. Continue from the current repository state. Do not restart, replace or rebuild the project.

13. Read this document fully and inspect the current working tree, recent changes, existing specifications, schema, migrations, APIs, UI and tests.

14. Map each requirement to existing code: implemented, partial, missing, conflicting or unknown.

15. Identify existing order, invoice, payment, inventory and reporting capabilities before proposing new modules.

16. Do not create a second POS, billing, stock ledger, invoice service or reporting pipeline if the existing system can be extended safely.

17. Keep Amazon/Flipkart sales sync explicitly out of scope. Implement only a manual marketplace product/listing visibility register in this phase, unless separately approved.

18. Prepare an integration plan with exact modules/files and data model impacts; identify breaking changes and migration needs.

19. Do not modify production data or perform destructive migrations without explicit approval and backup/recovery plan.

20. Implement in small increments with tests, preserving current working functionality.

21. Do not claim tax/legal compliance without jurisdiction-specific validation.

22. Do not introduce paid services, hosting upgrades or provider commitments without founder approval.

23. Report what was reused, changed, added, tested and what remains incomplete after each phase.

# 18. Founder-level product decision

**DigiTechzo Commerce should be the merchant's daily business control centre — not merely the place where the merchant's website is edited.**

A merchant should be able to open the platform on a phone, make a sale, issue a bill, know the remaining stock, see online and offline performance, answer an accountant's date-wise transaction request and understand what needs attention. This practical daily usefulness is the product experience that can distinguish DigiTechzo Commerce.
