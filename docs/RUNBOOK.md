# Runbook

Host-agnostic: hosting is undecided (D-01), so nothing here assumes a provider. Commands run on any Linux host with Node 22 and (for backups) the PostgreSQL client tools. Nothing here schedules, uploads or deploys anything by itself. Written 2026-12-13; steps marked **NOT VERIFIED** were not run.

## 1. Start, stop, check

| Task | Command |
|---|---|
| Install | `npm ci` (`.npmrc` sets `legacy-peer-deps=true`) |
| Build | `npm run build` (needs no database and no secrets) |
| Start | `NODE_ENV=production npm start` (reads the environment below; migrations run automatically on first database use) |
| Stop | Send SIGTERM to the `next start` process (systemd/docker/PM2 do this on stop). In-flight requests finish; there is no background worker yet |
| Liveness (cheap, no DB writes) | `GET /api/health` returns 200 `{"status":"ok"}` or 503 |
| Readiness | `GET /api/ready` returns 200 `{"status":"ready", "migrations":{"applied":N,"expected":N}}` or 503. Use it as the deploy gate and load-balancer check; it checks the database answers within 2 s and that every shipped migration is applied. Output has states and counts only |
| Logs | JSON, one object per line, stdout (info/debug) and stderr (warn/error). Secrets, tokens, card numbers and sensitive keys are redacted by `src/server/logging.ts`. Rotation is the host's job (journald, Docker log driver or logrotate); no rotation is configured here |

If the process exits on start with `startup refused: invalid configuration`, read the listed problems (names only, no values), fix the environment and start again.

## 2. Environment

Copy `.env.example`. Production requirements are enforced at startup (`src/server/config.ts`).

| Variable | Production | Notes |
|---|---|---|
| `DATABASE_URL` | required | `postgres://user:password@host:5432/db`. Empty means embedded PGlite, which production refuses unless `ALLOW_EMBEDDED_DB=true` (single-process trial only) |
| `APP_URL` | required | Public base URL, `https://...` (http only for localhost) |
| `STORE_ROOT_DOMAIN` | required | Bare host, e.g. `shops.example.com`; storefronts are `<store>.<STORE_ROOT_DOMAIN>`. Needs wildcard DNS and a wildcard certificate (not decided) |
| `TRUST_FORWARDED_HOST` | optional | `true` only behind a proxy that overwrites `X-Forwarded-Host` |
| `HSTS_ENABLED` | optional | `true` only once HTTPS is permanent. Browsers cache HSTS for a year; turning it on is hard to undo |
| `RATE_LIMIT_STORE` | optional | `memory` (default, one process) or `database` (shared, needed when running 2+ processes) |
| `LOG_LEVEL` | optional | `debug`, `info` (production default), `warn`, `error` |
| `WORKER_ROUTE_ENABLED`, `WORKER_SECRET` | reserved | No worker route exists yet. If enabled, `WORKER_SECRET` must be 32+ random characters |
| `PLATFORM_ADMIN_ENABLED` | optional (default off) | `true` turns on the staff portal at `/platform`; anything else, or unset, answers 404 everywhere. First admin: `PLATFORM_ADMIN_EMAIL=you@company.com npx tsx scripts/create-platform-admin.ts` (random password printed once; refuses a duplicate). Every sign-in needs password + authenticator code (set up at first sign-in) or a one-time recovery code (BL-PLT-23) |
| `PLATFORM_TOTP_KEY` | required when the portal is on in production | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts staff two-step secrets. Store it in the secret store; changing or losing it means every staff member needs a 2FA reset (section 5). Development without it uses a public dev key and logs a warning |
| `PLATFORM_ADMIN_ALLOW_NO_2FA` | obsolete | Ignored since BL-PLT-23; accepted so old env files do not fail |

Never commit `.env*`. Never paste real values into chat, tickets or logs.

## 3. Backup and restore (PostgreSQL)

Tools: `pg_dump`, `pg_restore`, `psql` (PostgreSQL 16 client), `node`, `sha256sum`. Scripts: `scripts/backup.sh`, `scripts/restore-verify.sh`, `scripts/lib-pgenv.sh`. Passwords are passed to the tools through `PG*` environment variables, never on a command line.

**Back up** (run on any machine that can reach the database):

```
DATABASE_URL='postgres://user:pw@host:5432/db' BACKUP_DIR=/path/to/backups scripts/backup.sh
```

- Writes `dtz-<UTC timestamp>.dump` (custom format, compressed, mode 600) plus a `.sha256`, and refuses to report success unless `pg_restore --list` can read the archive.
- Retention: deletes dumps older than `BACKUP_RETAIN_DAYS` (default 14) but always keeps the newest `BACKUP_MIN_KEEP` (default 3). Set `BACKUP_RETAIN_DAYS=0` to disable pruning.
- **Not a backup until it is elsewhere.** Copy `BACKUP_DIR` to a different machine or account. Where to, and the schedule (for example daily), are open decisions under D-01 / BL-PLT-10. No scheduler or cloud storage is configured by this repository.
- Suggested policy to confirm with the founder: daily dump, 14 days of dailies, plus a copy kept before every migration deploy. Target RPO (data you can lose) 24 hours; RTO (time to recover) a few hours. These are proposals, not measured or agreed.

**Prove a backup restores** (do this after setting up backups, monthly, and before risky migrations):

```
RESTORE_ADMIN_URL='postgres://admin:pw@scratch-host:5432/postgres' scripts/restore-verify.sh backups/dtz-....dump
```

It creates a brand-new scratch database, restores into it, checks the checksum, that every table in the dump exists, and that the applied migrations equal what this checkout ships, prints row counts for core tables, then drops the scratch database (even on failure). Use a non-production server, or accept an extra temporary database on the one you have. `KEEP_SCRATCH=1` keeps it for inspection. Exit code 0 means all checks passed.

**Real restore after a disaster** (manual, deliberate):
1. Stop the app (section 1) so nothing writes.
2. Run `restore-verify.sh` on the chosen dump first, to confirm it is good.
3. Create an empty database, then `pg_restore --no-owner --no-privileges --exit-on-error --dbname=<new db> <dump>` (connection details through `PG*` variables).
4. Point `DATABASE_URL` at the restored database, start the app, check `/api/ready`, then sign in and spot-check a store.
5. Keep the damaged database untouched until the incident review is done.

Evidence (2026-12-13, sandbox): throwaway PostgreSQL 16.15 cluster, app migrated by the app itself, `backup.sh` produced a 105 KB dump, `restore-verify.sh` printed "34 tables restored", "13 migrations applied (matches checkout)" and PASSED; a truncated dump and a checksum-mismatched dump were rejected; the scratch database was dropped in every case; retention pruning removed four aged dumps and kept the newest. **NOT VERIFIED:** restore on the real host, on Supabase or managed Postgres (permissions for `CREATE DATABASE` may differ), a large database, off-site copy. Embedded PGlite data (`.data/pglite`) is not covered: for dev, copy the directory while the app is stopped.

## 4. Incident basics

| Situation | First actions |
|---|---|
| Site down / 5xx | `GET /api/health`, then `/api/ready`. Read the newest error lines in the log (JSON; search `"level":"error"`). Quote the `trace_id` / `referenceId` the user saw to find the matching line. Roll back to the previous build if the failure began with a deploy |
| `/api/ready` 503, `migrations: behind` | The code expects migrations the database lacks. Start the app once (it migrates on first database use) or restore the matching code version. Never edit `drizzle.__drizzle_migrations` by hand |
| `/api/ready` 503, `database: unreachable/timeout` | Check the database host, credentials, connection limits (pool is small, max 5), disk space |
| Traffic flood / 429 spikes | Expected behaviour on abusive clients. If running 2+ processes make sure `RATE_LIMIT_STORE=database`. Block at the host or proxy; the app has no WAF |
| Suspected leaked event API key | Merchant rotates or disconnects the integration in the app (revokes immediately). Check `events` for the store's recent activity |
| Suspected data exposure | Preserve logs and a database dump first, rotate secrets (section 5), list affected tenants from audit and event data, decide on notification with the founder (D-06 legal not yet decided) |
| Data corruption / accidental deletion | Stop writes, take a fresh dump of the current state, then follow "Real restore" with the last good dump |

Record every incident: time, impact, cause, fix, follow-up. No incident log exists yet; start one in the repository docs when the first real merchant is live.

## 5. Secret rotation

| Secret | How to rotate | Effect |
|---|---|---|
| Database password | Change it in PostgreSQL, update `DATABASE_URL`, restart | Brief downtime while the app reconnects |
| `WORKER_SECRET` (when the worker exists) | Generate a new value (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`), update app and caller, restart | Old callers rejected immediately |
| Merchant event API key | Merchant action in the app (rotate), which revokes the old key at once | Merchant must update their site |
| User sessions (suspected compromise of the session table) | Delete rows from `sessions` for the affected user, or all rows to force everyone to sign in again | Users sign in again. Cookies hold random tokens whose hashes are stored; there is no signing key to rotate |
| Payment/AI/message provider keys | Not in use yet. They will live only in server environment variables; rotate at the provider, update the variable, restart | n/a |
| `PLATFORM_TOTP_KEY` | No re-encryption tool yet (logged in BL-PLT-23). Set the new key, restart, then reset two-step for every staff member (below) | Each staff member sets up their authenticator again at next sign-in |
| Backup files | Dumps contain all tenant data and password hashes: keep mode 600, encrypt before moving off the machine (not built), delete on retention | n/a |

After any rotation, confirm `/api/ready` is 200 and check the log for errors for 10 minutes.

### Staff two-step sign-in reset (lost phone and recovery codes)

1. Confirm the request really comes from that staff member (call them on a known number). Never reset on an email or chat request alone.
2. On the server: `PLATFORM_ADMIN_EMAIL=staff@company.com DATABASE_URL=... npx tsx scripts/reset-platform-admin-2fa.ts`.
3. Effect: their authenticator secret and recovery codes are deleted, all their sessions end at once, and they set up two-step again at their next sign-in (password still needed). An audit row `platform.2fa.reset` is written. There is no web page that can do this.
4. If `PLATFORM_TOTP_KEY` was lost or changed, run step 2 for every staff member.

## 6. Shared rate limiting (multi-process)

Default is per-process memory (fine for one process). Before running two or more app processes set `RATE_LIMIT_STORE=database`. Limits then live in the table `rate_limit_buckets` (one atomic upsert per check; rows older than their refill window are pruned automatically, at most 500 per ~64th check). If the database is unreachable the limiter logs a warning and uses the in-process bucket for that call; it never silently allows everything. **NOT VERIFIED:** behaviour with two real app processes under load (verified: 80 concurrent checks from two connection pools on real PostgreSQL 16 allowed exactly the bucket size).

## 7. Continuous integration

A proposed workflow is kept in `ops/ci.yml.proposed` and is **not active**. Copied to `.github/workflows/ci.yml` it would run typecheck, lint, tests and build on pull requests and pushes to `main`. It has no secrets and no deploy step. **It consumes GitHub Actions minutes as soon as it is activated** (roughly 3-6 minutes per run on a standard runner; free-plan minutes are limited for private repositories). Browser e2e is deliberately not included yet. Making it a required check is a GitHub repository setting (branch protection), not part of this file.
