/**
 * `npm run worker`: a long-running loop around runWorkerTick, for a second small process.
 * Needs a real Postgres (DATABASE_URL): the embedded PGlite file belongs to ONE process, so with PGlite
 * use POST /api/internal/worker-tick from the web process instead. Safe to run next to other workers
 * and next to the cron route: claims are lease based.
 * SIGINT/SIGTERM finish the current bounded tick, then exit 0.
 */
import { createDb } from "@/server/db/factory";
import { senderFromEnv } from "@/server/modules/test-outbox-sender";
import { reverifyLimitFromEnv, runWorkerTick } from "./tick";

const idleMs = Math.min(Math.max(Number(process.env.WORKER_POLL_MS) || 5_000, 1_000), 60_000);
const busyMs = 250;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("worker: DATABASE_URL is empty. The embedded database allows one process; call POST /api/internal/worker-tick instead.");
    process.exit(2);
  }
  const db = await createDb({ databaseUrl: process.env.DATABASE_URL, migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined });
  const sender = senderFromEnv(db);
  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = (signal: string) => {
    console.log(`worker: ${signal} received, finishing the current pass`);
    stopping = true;
    wake?.();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(t);
        resolve();
      };
    });

  console.log(`worker: started (idle poll ${idleMs} ms, sender ${process.env.MESSAGE_SENDER === "test_outbox" ? "test outbox" : "not configured"})`);
  while (!stopping) {
    let delay = idleMs;
    try {
      const r = await runWorkerTick(db, { sender, reverifyDomainsLimit: reverifyLimitFromEnv() });
      if (r.runs.claimed > 0 || r.reconciledStores) {
        console.log("worker: pass", JSON.stringify({ ms: r.durationMs, runs: r.runs, reconciled: r.reconciledStores }));
      }
      // Keep draining while there is work; otherwise idle.
      if (r.runs.claimed > 0) delay = busyMs;
    } catch (error) {
      console.error("worker: pass failed", error instanceof Error ? error.message : "unknown");
      delay = Math.max(idleMs, 10_000);
    }
    if (!stopping) await sleep(delay);
  }
  console.log("worker: stopped");
  process.exit(0);
}

void main();
