# Technical decisions (pointer)

The full log is `docs/DECISIONS.md` (ADR-style, one entry per decision, with cost and reversibility). This page lists the decisions taken in the autonomous window so a reader does not have to scan the whole log.

| Decision | Choice | Why / cost |
|---|---|---|
| Assistant engine | Built-in rules engine by default; Gemini (approved) or merchant's own key (Gemini, OpenAI-compatible, Anthropic) | Zero fixed cost; cost per token only when a live key is set. Default Gemini model `gemini-3.5-flash` (`gemini-2.5-flash` returns 404 for new accounts, checked 2026-12-25) |
| Merchant AI keys | AES-256-GCM secret box, AAD tenant:store:kind; write-only in UI; never logged | Needs `INTEGRATION_CREDENTIALS_KEY` |
| Media storage | In the main database (250 MB per organisation) for the pilot | No extra service; revisit with D-11 |
| Studio images | Real edits (light, crops, backdrop) free; AI scene images and try-on only with merchant key | No platform-paid AI |
| Buyer accounts | Per-store identity, cookie `dtz_buyer_<store>`; separate from merchant sessions | Isolation; sign-up refused until an email provider exists |
| WooCommerce | Read-only mirror, webhooks verified by signature, SSRF-guarded client | No write-back |
| Tax / invoice | Engineering rules for India GST, frozen on the order; not tax-reviewed | D-14 open |
| Migrations | 0001–0028, additive; renumbered on merge, hand-ordered where FK needed a unique first | No destructive change |
| Redirects on host-mode stores | Buyer actions return a destination, browser navigates | Server `redirect()` 404s behind the proxy rewrite |
| Shell links | No prefetch | Dynamic routes were all server-rendered on every page |
