# Baseline: sandbox measurements (cost plan Phase 0)

**This is NOT the production host.** Hosting is undecided. These numbers describe the build sandbox only and must not be used to claim capacity ("N merchants") or to size production.

| Item | Sandbox value | Target in cost directive |
|---|---|---|
| CPU / RAM | 4 CPU, 16 GB | 1 CPU, 1 GB, ~100 processes (baseline assumption) |
| Node | 22.23 | >= 22 |
| Database | PGlite embedded (in-process) | One Postgres (host undecided) |
| Static bundle | 19 chunks, 712 KB (`.next/static`) | n/a |
| `next start` resident memory | about 550-600 MB per `next-server` process; two processes were listed, so the split between a wrapper and the server is NOT VERIFIED | must fit with the DB inside ~1 GB |
| `/api/health` latency, local, n=300 | p50 3.8 ms, p95 7.6 ms | n/a |
| Event intake, rejected key (no DB write), n=300 | p50 4.7 ms, p95 7.9 ms | n/a |
| Test suite | 150+ tests in about 60 s | n/a |

## What this tells us
- **Memory is the first risk.** A production Next.js server alone used over half of the 1 GB baseline in the sandbox, before a database. A 1 GB host is likely too small for app plus database; this must be re-measured on the real host before anything is promised.
- **Not measured yet (needs the real host):** event intake with DB writes under load, concurrent merchants, noisy-neighbour behaviour, queue depth, slow queries, bandwidth. These stay open until hosting is chosen (Phase 6).

## How to repeat
`npm run build`, start with `next start -p 3400` and a throwaway `PGLITE_DIR`, then read `VmRSS` from `/proc/<pid>/status` and time requests with a small script.
