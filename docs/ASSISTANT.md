# Chat Everything assistant

Merchants run the admin by typing or speaking ("how many orders today?", "add a product called Blue Kurta at 499 with 20 in stock", "change my brand colour to maroon"). English, Tamil and Tanglish. The normal admin screens stay. Backlog: BL-AST-01..08. Decisions: ADR-AST-01..03 in [DECISIONS.md](DECISIONS.md).

## Where things are

| Part | Path |
|---|---|
| Action registry (everything it can do) | `src/server/assistant/actions/*` (one file per module, listed in `index.ts`) |
| Orchestrator (turn loop, confirmations, audit) | `src/server/assistant/orchestrator.ts` |
| Conversations, messages, pending confirmations | `src/server/assistant/conversations.ts`, tables in `src/server/db/schema-assistant.ts`, migration `drizzle/0025_assistant.sql` |
| Engines | `src/server/assistant/providers/`: `rules` + `rules-parser` (built-in), `gemini`, `openai-compatible`, `anthropic`, shared `llm-http`, `protocol`, `resolve` |
| Merchant AI key settings | `src/server/modules/ai-settings.ts`, `/app/settings/ai` |
| Outbound safety | `src/server/security/safe-http.ts` (SSRF guard), `secret-box.ts` (AES-256-GCM) |
| API | `GET/POST /api/app/assistant` |
| UI | `src/components/assistant/` (`chat`, `cards`, `launcher`), `/app/assistant`, launcher in the `/app` shell |
| Voice | `src/lib/speech.ts` |

## How one message is handled

1. `POST /api/app/assistant`: session required, same-origin + JSON only, 20 messages burst then 1 per 3 s per user, 8 KB body, 1,000 characters of text.
2. The message is stored (`client message id` makes a re-send return the stored answer; nothing runs twice).
3. The engine proposes tool calls. Every engine is called through the AI gateway (`AiService`): redaction, usage row, tenant cap.
4. Each call: known action → Zod validation → `authorize(ctx, action.permission)` → risk policy → executor. Executors only call domain modules (which authorize and filter by tenant again). Store and product names are resolved inside `ctx.tenantId`; ids from a model are never trusted.
5. `read` and `write` run at once. `destructive`, money (price, shipping, tax, COD), publish/unpublish, archive, SEO and replacing a design draft return a **confirmation card**. It is stored server-side (10 minutes, single use, bound to user + tenant + conversation, permission re-checked at confirm) and runs only when the merchant presses Confirm or types yes in a later turn.
6. Any change a live model proposes **after it has read store data** in the same turn always needs confirmation (prompt-injection defence).
7. The reply text for changes is written by the server from the executor result. "Done" appears only when the module returned success. States: done, needs confirmation, cancelled, failed (reason), not permitted, not available yet, clarify.
8. Each executed change writes an audit row `assistant.action` (who, action, target id, `via: assistant`, idempotency key).

Bounds: 6 tool calls per message, 4 model rounds, 2,048 output tokens per round, last 60 messages loaded.

## Actions (36)

| Action | Risk | Permission |
|---|---|---|
| `orders.summary` | read | `orders.read` |
| `orders.list_recent` | read | `orders.read` |
| `orders.find` | read | `orders.read` |
| `products.search` | read | `catalogue.read` |
| `inventory.low_stock` | read | `catalogue.read` |
| `products.create` | write | `catalogue.write` |
| `products.update_price` | write (confirm) | `catalogue.write` |
| `products.set_status` | write | `catalogue.write` |
| `inventory.adjust` | write | `catalogue.write` |
| `products.archive` | destructive (confirm) | `catalogue.write` |
| `categories.create` | write | `catalogue.write` |
| `categories.list` | read | `catalogue.read` |
| `brand.read` | read | `brand.read` |
| `brand.update` | write | `brand.manage` |
| `storefront.read` | read | `storefront.manage` |
| `storefront.update` | write | `storefront.manage` |
| `blog.list` | read | `blog.write` |
| `blog.draft` | write (draft only) | `blog.write` |
| `blog.publish` | write (confirm) | `blog.publish` |
| `seo.read` | read | `seo.manage` |
| `seo.update` | write (confirm) | `seo.manage` |
| `settings.read` | read | `orders.read` |
| `settings.update` | write (confirm) | `store.update` |
| `settings.confirm_shipping_tax_review` | write (confirm) | `store.update` |
| `stores.list` | read | `store.read` |
| `store.create` | write | `store.create` |
| `store.publish_status` | read | `store.read` |
| `store.publish` | destructive (confirm) | `store.publish` |
| `store.unpublish` | destructive (confirm) | `store.publish` |
| `domains.list` | read | `domain.manage` |
| `design.status` | read | `storefront.design` |
| `design.compose` | write (confirm) | `storefront.design` |
| `design.sections` | write | `storefront.design` |
| `design.publish` | destructive (confirm) | `storefront.publish` |
| `design.rollback` | destructive (confirm) | `storefront.publish` |
| `woocommerce.status` | read | `integration.read` |
| `woocommerce.import` | write | `connector.sync` |
| `navigate` | read | `assistant.use` |
| `help` | read | `assistant.use` |

Not wired, and why:

| Capability | Reason |
|---|---|
| Order changes (advance status, cancel, refund, cash collected) | Money/irreversible; left to the order page for the first release. Module functions exist; needs a confirm-card design per transition |
| Bulk changes (more than one product at a time) | Deliberately refused by the built-in engine; no bulk module function |
| Logo and images | No media upload exists (D-11) |
| Custom storefront colours | Theme presets only exist; brand colours are saved in the brand profile and the reply says so |
| Homepage section text, palette, chosen products | Use the design editor; chat does show/hide/order, compose, publish, rollback |
| Add/verify/remove a domain | Read only by chat; DNS steps need the screen |
| WooCommerce connect, keys, webhook secret, disconnect | Secrets are never typed into chat |
| Apply a template pack, automations, customers | Not registered yet |
| Team invitations, dashboard analytics | Modules exist; no assistant file yet (add one, see below) |
| Shopify | Not built |

## How to add an action

1. Create `src/server/assistant/actions/<module>.ts` exporting an `ActionModule` (copy `domains.ts` for a read, `design.ts` for confirm flows).
2. Use `defineAction({ name: "module.verb", title, description, input: z.object(...), permission, risk, execute })`. `title` is the step text the merchant sees ("Checking your domains").
3. In `execute(env, input)` call **only** domain module functions with `env.db` and `env.ctx`. Resolve the store with `resolveStore`/`resolveNativeStore(env, input.store)`; never accept ids in the input schema.
4. `risk: "destructive"` or `confirm: true` requires `preview()` returning the confirmation card (exact change + target).
5. Return `{ status: "done", summary, cards?, data?, target }`. `summary` is shown to the merchant; `data` is what a live model sees, so keep customer details and secrets out of it.
6. Add the module to `MODULES` in `actions/index.ts`. Optionally teach the built-in engine a phrase in `providers/rules-parser.ts`.
7. Tests: one end-to-end case, one permission denial, one cross-tenant case in `tests/integration/assistant.test.ts`.

## Engines

Order per message: **merchant's own key → platform-managed Gemini → built-in**. If the chosen live engine fails, times out or answers nonsense, the built-in engine answers the same message and the reply says so ("… did not answer, so the built-in assistant handled this message"). A failed merchant key falls back to the built-in engine, not to the platform provider.

| Engine | When | Cost | Data leaving the server |
|---|---|---|---|
| Built-in (`rules`) | Default; always in tests | None | Nothing |
| Platform Gemini | `ASSISTANT_PROVIDER=gemini` **and** `AI_LIVE_PROVIDER_APPROVED=true` **and** `GEMINI_API_KEY`; model `ASSISTANT_GEMINI_MODEL` (default `gemini-3.5-flash`; the earlier default `gemini-2.5-flash` now returns 404 for new accounts, verified 2026-12-25) | Billed by Google to the platform account per token. No price is hard-coded: cost is recorded only when the model has a row in the pricing table, otherwise "unknown". Counts against the tenant's monthly AI cap | The merchant's message, the last few of their messages, store name, today's date, tool descriptions, tool results |
| Merchant key (`openai_compatible`, `anthropic`, `gemini`) | Saved by owner/admin at `/app/settings/ai` | Billed by the provider to the merchant. Usage rows are marked `billing: merchant_key`, cost left empty, not counted against the platform cap | Same as above, to the merchant's provider |

Before any provider call: the gateway redacts API keys, tokens, passwords and card numbers; order tools return counts, totals and order numbers, not customer names, emails, phones or addresses; tenant, store and user ids are not sent. The built-in engine is not a general chatbot: unknown requests get "I can't do that yet" plus what it can do.

### Merchant keys

- AES-256-GCM (`secret-box.ts`), bound to the tenant and to the purpose `ai-provider-key`. Requires `INTEGRATION_CREDENTIALS_KEY`; without it saving fails with a clear message (no development-key fallback for this feature).
- Write-only: the UI shows provider, model and the last 4 characters. The key is never returned to the browser, logged, audited or put in a prompt or error. Rotate = save a new key; delete removes it.
- A saved key is never reused when the provider type or base URL changes (it must be entered again).
- Custom base URL: https only, no user:password, no query string, private/loopback/link-local/metadata addresses refused after DNS resolution, connection pinned to the checked address, redirects off, 25 s timeout, 1 MB response cap, bounded retries.
- "Test connection" makes one minimal real call: works / invalid key / model not found / rate limited / network blocked / failed.
- Permission `ai.settings.manage`: owner and admin.

## Voice

- Browser speech recognition (`SpeechRecognition`), languages ta-IN, en-IN, en-US. No server cost; a one-time notice says the browser may send audio to its own speech service.
- The transcript is put in the message box to edit; it is sent automatically only if the merchant turns that on.
- Unsupported browser or denied microphone: a plain message, typing keeps working.
- Spoken replies (`speechSynthesis`) are off by default.
- Server speech-to-text: interface only, returns "not configured" (a paid provider needs approval). No audio reaches or is stored on the server.
- The page header now allows the microphone for this site only (`Permissions-Policy: microphone=(self)`).

## Known limits

| Limit | Note |
|---|---|
| No streaming | The indicator says "Working on it…"; real per-step results appear with the reply |
| Recording indicator | Animated bars and a timer, not a true waveform |
| Live model, later rounds | If a provider fails after tools already ran, the turn ends with the server-written results |
| Rate limiter, gateway breakers | In memory, per process (BL-AIG-09) |
| Live Gemini | NOT VERIFIED, see below |

## Checks

- `npm test`: `tests/unit/assistant-rules.test.ts` (phrasings), `tests/unit/assistant-core.test.ts`, `tests/integration/assistant.test.ts` (HTTP mocked; no network).
- `tests/e2e/assistant.spec.ts`: built-in engine only.
- Opt-in live smoke (never part of `npm test`): `NODE_USE_ENV_PROXY=1 GEMINI_API_KEY=… npx tsx scripts/assistant-live-smoke.ts`. Synthetic data, at most 20 requests, prints statuses and replies only.
- Live smoke run on 2026-12-21 from the build sandbox: **NOT VERIFIED**. `gemini-2.5-flash` returned HTTP 404 on all 6 requests; `gemini-flash-latest` returned HTTP 503 then 429. 18 requests used. In every case the built-in engine answered and the reply said so. Real microphone behaviour is also NOT VERIFIED (unit-tested with a mocked recogniser).
