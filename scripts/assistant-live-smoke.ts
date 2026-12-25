/**
 * OPT-IN live smoke test of the platform-managed Gemini engine. NEVER part of `npm test`.
 *
 *   NODE_USE_ENV_PROXY=1 GEMINI_API_KEY=<key> npx tsx scripts/assistant-live-smoke.ts
 *
 * - Runs against a throwaway in-memory database with SYNTHETIC data only (no real merchant, name or email).
 * - Makes at most MAX_REQUESTS HTTPS requests to generativelanguage.googleapis.com, then stops.
 * - Never prints the key, request headers or response bodies; only statuses and the assistant's replies.
 * - Exit code 0 only when every case was answered by the live model (no fallback to the built-in engine).
 */
import { freshDb, makeTenant } from "../tests/helpers";
import { runTurn } from "../src/server/assistant/orchestrator";
import { createNativeStore } from "../src/server/modules/stores";
import { aiUsage } from "../src/server/db/schema";
import { eq } from "drizzle-orm";
import { SafeHttpError, type Transport } from "../src/server/security/safe-http";

const MAX_REQUESTS = 20;
let requests = 0;
const statuses: number[] = [];

/** fetch-based transport so the sandbox/CI egress proxy (HTTPS_PROXY) is honoured. Redirects are refused. */
const transport: Transport = async (req) => {
  if (req.url.hostname !== "generativelanguage.googleapis.com") throw new SafeHttpError("blocked_address", "smoke test only talks to Gemini");
  if (++requests > MAX_REQUESTS) throw new SafeHttpError("network", "request budget used up");
  try {
    const res = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body, redirect: "error", signal: AbortSignal.timeout(req.timeoutMs) });
    const body = await res.text();
    statuses.push(res.status);
    if (body.length > req.maxBytes) throw new SafeHttpError("too_large", "response too large");
    return { status: res.status, body };
  } catch (e) {
    if (e instanceof SafeHttpError) throw e;
    throw new SafeHttpError((e as Error).name === "TimeoutError" ? "timeout" : "network", "request failed");
  }
};

const CASES: { lang: string; text: string; expectAction?: string }[] = [
  { lang: "English", text: "How many orders came today?", expectAction: "orders.summary" },
  { lang: "English", text: "Add a product called Test Cotton Kurta at 499 rupees with 20 in stock", expectAction: "products.create" },
  { lang: "Tamil", text: "இன்று எத்தனை ஆர்டர் வந்திருக்கு?", expectAction: "orders.summary" },
  { lang: "Tamil", text: "என் பிராண்ட் நிறத்தை மெரூன் ஆக மாற்று", expectAction: "brand.update" },
  { lang: "Tanglish", text: "stock kammiya irukura products kaattu", expectAction: "inventory.low_stock" },
  { lang: "Tanglish", text: "Test Cotton Kurta vilai 599 ah maathu", expectAction: "products.update_price" },
];

async function main() {
  const env = { ASSISTANT_PROVIDER: "gemini", AI_LIVE_PROVIDER_APPROVED: "true", GEMINI_API_KEY: process.env.GEMINI_API_KEY || "dummy-key-replaced-by-proxy", ASSISTANT_GEMINI_MODEL: process.env.ASSISTANT_GEMINI_MODEL };
  const db = await freshDb();
  const ctx = await makeTenant(db, "smoke");
  const store = await createNativeStore(db, ctx, { name: "Synthetic Test Store", country: "IN", currency: "INR", timezone: "Asia/Kolkata" });
  const deps = { env, http: { resolve: async () => [{ address: "93.184.216.34", family: 4 as const }], transport } };
  let live = 0;
  for (const c of CASES) {
    if (requests >= MAX_REQUESTS - 1) break;
    const r = await runTurn(db, ctx, { activeStoreId: store.id }, { text: c.text }, deps);
    const m = r.messages.at(-1)!;
    const actions = (m.steps ?? []).map((s) => s.action);
    const fellBack = Boolean(m.notice);
    const ok = !fellBack && (!c.expectAction || actions.includes(c.expectAction));
    if (!fellBack) live++;
    console.log(`${ok ? "PASS" : "FAIL"} [${c.lang}] "${c.text}"\n     status=${m.status} actions=[${actions.join(", ")}] ${fellBack ? "FELL BACK to built-in engine" : "answered by live model"}\n     reply: ${m.text.replace(/\s+/g, " ").slice(0, 200)}`);
  }
  const usage = await db.select().from(aiUsage).where(eq(aiUsage.tenantId, ctx.tenantId));
  const g = usage.filter((u) => u.provider === "google-gemini");
  console.log(`\nHTTP requests: ${requests} (statuses: ${statuses.join(", ") || "none"})`);
  console.log(`Usage rows: ${g.length} gemini (${g.filter((u) => u.status === "succeeded").length} succeeded), input units ${g.reduce((a, u) => a + u.inputUnits, 0)}, output units ${g.reduce((a, u) => a + u.outputUnits, 0)}, cost ${g.some((u) => u.costEstimateMicros !== null) ? "estimated from pricing table" : "unknown (model not in pricing table)"}`);
  console.log(`Live answers: ${live}/${CASES.length}`);
  process.exit(live === CASES.length ? 0 : 1);
}
main().catch((e) => {
  console.error("Smoke test crashed:", (e as Error).message);
  process.exit(2);
});
