# Unified Operations (POS, billing, inventory, audit): gap map and plan

Source: [specs/Unified_Billing_Inventory_Audit_Mobile_Operations_Specification.md](specs/Unified_Billing_Inventory_Audit_Mobile_Operations_Specification.md) (UBA). Phase A of that spec (audit the existing build) done 2026-12-13 by reading code; nothing was changed. Status words: implemented, partial, missing.

## Direction change
| Item | Before | Now |
|---|---|---|
| POS / offline sales | PRD R-ADV-04 "Advanced" | **Core.** UBA makes daily operations (sell, bill, stock, reports) the product centre |
| Invoices, audit exports, unified stock ledger | Not in MVP list | **Core** |
| Marketplace (Amazon/Flipkart) | Out of scope | **Manual listing register only.** No order/sales sync, no marketplace credentials |
| Tax/legal | Flat tax % in settings | Unchanged rule: configurable per market, **no compliance claims** until reviewed (D-05, D-06) |

## Gap map (UBA section -> current code)
| UBA | Requirement | State | What exists / what is missing |
|---|---|---|---|
| §3 | One canonical product/SKU, variants, barcode | implemented | `products`, `variants` (SKU, barcode, price); channel visibility flags missing |
| §3 | Sales channel on every order | **missing** | `orders` has no channel; all orders are online |
| §3,§12 | Shared order/sale model for POS | partial | Order + items + customer + payment reuse is possible; POS capture fields and `channel` missing |
| §4.1 | On-hand / reserved / available / incoming / damaged | **partial** | Only `inventory_levels.on_hand`; stock is consumed at order placement, restocked on cancel; no reserved, incoming, quarantined or computed available; no reservation expiry for unpaid online orders (known gap) |
| §4.1 | Stock by location | **missing** | Per variant per store only; no locations |
| §12 | Append-only stock ledger | implemented | `stock_movements` (insert-only, `on_hand_after`); reasons restock/correction/damaged/returned/sold/other. Needs reference to order/sale/return and actor on every sale movement (verify) |
| §4.2 | Online reserve/commit policy | partial | Immediate deduction; configurable reservation policy missing |
| §4.3 | POS sale (mobile), receipt | **missing** | None |
| §4.4 | Return records, credit note, restock only after inspection | **missing** | `recordRefund` is status-only; no return entity; cancel restocks automatically |
| §5 | Invoice/receipt: numbering series, immutable issue, credit note, PDF | **missing** | Only order numbers (per-store counter, concurrency-safe pattern reusable) |
| §5.3 | Payment status separate from invoice status | partial | Order/payment state machines exist; invoice state machine missing |
| §3 | Payment methods cash/UPI/card/other, split | partial | COD, fake online; no cash/UPI/card capture, no tender records |
| §6 | Dashboard (gross/net, online vs offline, collected, unpaid, low stock) with drill-down | **missing** | Overview shows no numbers by design |
| §7 | Date-basis filters, registers, daily closing, Audit Pack, CSV/XLSX/PDF, async export with expiry, export audit | **missing** | `audit_logs` exist (no viewer); `operations` table can carry export jobs |
| §7.4 | Reconciliation flags (unmatched/duplicate/amount mismatch) | partial | Payment confirmation already rejects amount/currency mismatch and records an event; no reconciliation report |
| §8 | Marketplace listing register | **missing** | None |
| §9 | Mobile nav Home/Sell/Orders/Products/Stock/Reports/More; Tamil + English | **missing** | Responsive shell exists; navigation differs; no localisation layer |
| §9.3 | Camera barcode scan | **missing** | Search-by-SKU first, scanning later |
| §10 | Roles incl. cashier, inventory staff, accountant/auditor; location scope | partial | 5 roles (owner, admin, manager, staff, analyst); no cashier/inventory/auditor, no location scope, no export permission |
| §12 | Idempotency for POS completion, payments, stock | implemented for online | Same pattern must cover POS |
| §15 | Last unit race online vs POS | partial | Online race tested; POS channel not built |

## Plan (small increments; reuse, never a second system)
| Phase | Build | Exit criteria (UBA §14/§15) | Depends |
|---|---|---|---|
| B Unified data foundation | `channel` on orders; locations (default location per store); order/stock-movement references; reservation model (reserved vs on-hand, configurable policy, expiry job on the worker); extra roles + permissions (cashier, inventory, auditor, `reports.export`) | Online and POS transactions trace to the same SKU and ledger; last-unit race holds across channels | Cart/checkout merge, worker merge |
| C POS + invoices | Mobile-first Sell screen (search/tiles/qty/discount/payment method), walk-in customer, invoice/receipt with numbering series, immutable issue, credit notes, PDF receipt, sale history | Cashier completes and retrieves a test sale on a phone; concurrent invoice numbers unique | B |
| D Returns + inventory | Return records, refund separate from restock, inspection/disposition, adjustments with reason codes | Refund does not auto-restock; all movements traceable | C |
| E Audit centre | Dashboard with drill-down, registers (sales, payments, invoices, refunds, stock, daily closing, audit log), date-basis + timezone, CSV first then XLSX/PDF, async export jobs with expiry, export audit, Audit Pack | Accountant gets a period pack whose totals reconcile to rows; auditor cannot edit | C, D |
| F Marketplace register | Manual listing records linked to variants, status vocabulary, "missing/needs review" filters; labelled merchant-entered | No sales data shown for marketplaces | B |
| G UX | New nav, Tamil/English strings layer, guided setup, usability pass | Key tasks at 390px | C |
| H Industry | Template packs (Apparel size/colour first) feed POS variant selection | Same core, no fork | Template merge |

## Backlog rows
| ID | Task | UBA | Phase |
|---|---|---|---|
| BL-OPS-01 | `orders.channel` (online, pos, manual) + migration backfill online | §3 | B |
| BL-OPS-02 | Store locations and per-location inventory levels | §4.1 | B |
| BL-OPS-03 | Reserved/available/incoming/quarantined quantities, reservation policy, expiry via worker | §4.1-4.2 | B |
| BL-OPS-04 | Roles cashier, inventory, auditor; `reports.read`/`reports.export`/`pos.sell`/`stock.adjust`; location scope | §10 | B |
| BL-OPS-05 | POS Sell screen and idempotent sale completion | §4.3, §5.1 | C |
| BL-OPS-06 | Invoice numbering series, immutable issue, credit notes, PDF | §5 | C |
| BL-OPS-07 | Tender records (cash/UPI/card/other), split later | §3 | C |
| BL-OPS-08 | Return record, refund vs restock separation | §4.4 | D |
| BL-OPS-09 | Dashboard metrics with drill-down | §6 | E |
| BL-OPS-10 | Registers, date basis, async CSV export with expiry and export audit; XLSX, PDF; Audit Pack; daily closing | §7 | E |
| BL-OPS-11 | Reconciliation exceptions report | §7.4 | E |
| BL-OPS-12 | Marketplace listing register (manual) | §8 | F |
| BL-OPS-13 | Mobile nav + Tamil/English strings | §9 | G |
| BL-OPS-14 | Camera barcode scanning (progressive) | §9.3 | G |

## Rules carried forward
- Extend `orders`, `payments`, `inventory_levels`, `stock_movements`, `operations`, `audit_logs`; do not add a parallel stock, order or invoice system.
- No offline POS promise until local persistence and conflict handling are built and tested; a network failure must never show a false completed sale or a duplicate bill.
- No tax or statutory invoice claims; tax rates are merchant configuration. India GST/HSN layout needs review (D-05, D-06).
- No marketplace credentials, no marketplace revenue, no real-time listing claims.
- No hardware (printers, scanners) promised before validation; PDF/browser print first.

## Decisions for the founder
| ID | Question | Recommendation |
|---|---|---|
| D-14 | Invoice format and tax layout for the launch market (India GST invoice fields, HSN, place of supply) must be reviewed by a tax professional before we call any document an invoice | Ship "receipt/bill" wording first; add statutory fields after review |
| D-15 | Is Tamil + English enough for the first release interface? | Yes, build a string layer so others can follow |
| D-16 | POS first release without offline mode, and without hardware (printer/scanner)? | Yes |

## Status 2026-12-25: first vertical slice built (native stores)
| Item | State | Notes |
|---|---|---|
| Counter billing `/app/stores/[id]/counter` | implemented | Order `source=counter`, `payment_method=counter`; priced by `priceCart` with the pickup method (same totals as online); stock via `applyStockDelta`; invoice number issued at sale; bill key idempotency; void = shared cancel path + recorded refund (orders.refund roles). Payments are staff-RECORDED (cash/card/UPI at counter), no provider. Typed SKU/name search only (no camera) |
| Stock audit `/stock-audit` | implemented | draft, counting, reviewed, applied/cancelled; max 2000 lines; tracked variants only; apply needs catalogue.write; reason `stock_audit` |
| Day close `/day-close` | implemented | One per store/date (store time zone); immutable; no bill/void on a closed day; owner-only reopen, audited; revision counter |
| Assistant | implemented | counter.today, stock.audit_status, day.summary (reads); day.close (confirmed) |
| Permissions | added | counter.bill, stock.audit (admin, manager, staff); day.close (admin, manager); owner has all |
| Not done | | Partial returns UI at counter (use order Returns), credit notes, split tender, camera scan, locations, reservations |
