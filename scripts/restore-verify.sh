#!/usr/bin/env bash
# Proves a backup restores: creates a scratch database, pg_restore's the dump into it, checks it, drops it.
# It never touches the production database and refuses to run unless the scratch database is brand new.
#
#   RESTORE_ADMIN_URL=postgres://admin:pw@host:5432/postgres  scripts/restore-verify.sh [backups/dtz-....dump]
#
# Environment:
#   RESTORE_ADMIN_URL   a role that may CREATE/DROP DATABASE on a NON-PRODUCTION server (required). Point it at a
#                       scratch server or at a server where an extra throwaway database is acceptable.
#   BACKUP_DIR          used to find the newest dump when no file is given (default ./backups)
#   KEEP_SCRATCH        set to 1 to keep the restored database for inspection (default: dropped)
#
# Checks: checksum matches (.sha256, if present); pg_restore exits 0; every table in the dump exists after
# restore; applied migrations == migrations shipped in drizzle/meta/_journal.json (when run from the repo);
# prints row counts of core tables. Exit code 0 only if all checks pass.
set -euo pipefail
umask 077
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
# shellcheck source=lib-pgenv.sh
. "$here/lib-pgenv.sh"
need_cmd psql; need_cmd pg_restore; need_cmd node

: "${RESTORE_ADMIN_URL:?RESTORE_ADMIN_URL is required (admin connection to a non-production server)}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
dump="${1:-}"
if [ -z "$dump" ]; then dump="$(ls -1t "$BACKUP_DIR"/dtz-*.dump 2>/dev/null | head -n1 || true)"; fi
[ -n "$dump" ] && [ -f "$dump" ] || { echo "ERROR: no dump file found (pass a path or set BACKUP_DIR)" >&2; exit 2; }

if [ -f "$dump.sha256" ]; then
  ( cd "$(dirname "$dump")" && sha256sum --check --status "$(basename "$dump").sha256" ) \
    || { echo "FAIL: checksum mismatch for $dump (file damaged or modified)" >&2; exit 1; }
  echo "ok: checksum matches"
else
  echo "warn: no .sha256 next to the dump; integrity not checked"
fi

pgenv_from_url "$RESTORE_ADMIN_URL"
admin_db="$PGDATABASE"
scratch="dtz_restore_verify_$(date -u +%Y%m%d%H%M%S)_$$"
case "$scratch" in *[!a-z0-9_]*) echo "ERROR: bad scratch name" >&2; exit 2;; esac
psql_admin() { psql -X -q -v ON_ERROR_STOP=1 -d "$admin_db" "$@"; }
psql_scratch() { psql -X -q -v ON_ERROR_STOP=1 -d "$scratch" "$@"; }

cleanup() {
  if [ "${KEEP_SCRATCH:-0}" = "1" ]; then echo "kept scratch database $scratch"; return; fi
  psql_admin -c "drop database if exists \"$scratch\" with (force)" >/dev/null 2>&1 || echo "warn: could not drop $scratch; drop it manually" >&2
}
trap cleanup EXIT

echo "restore-verify: creating scratch database $scratch on $PGHOST:$PGPORT"
psql_admin -c "create database \"$scratch\""
echo "restore-verify: restoring $(basename "$dump") ..."
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$scratch" "$dump"

# 1. every table in the dump's table of contents exists in the restored database
mapfile -t dump_tables < <(pg_restore --list "$dump" | awk '$4=="TABLE" && $5=="public" {print $6}' | sort -u)
[ "${#dump_tables[@]}" -gt 0 ] || { echo "FAIL: dump contains no public tables" >&2; exit 1; }
missing=0
for t in "${dump_tables[@]}"; do
  [ "$(psql_scratch -Atc "select to_regclass('public.\"$t\"') is not null")" = "t" ] || { echo "FAIL: table $t missing after restore" >&2; missing=1; }
done
[ "$missing" -eq 0 ] || exit 1
echo "ok: ${#dump_tables[@]} tables restored"

# 2. migrations: applied count equals what this checkout ships
applied="$(psql_scratch -Atc 'select count(*) from drizzle.__drizzle_migrations')"
if [ -f "$repo/drizzle/meta/_journal.json" ]; then
  expected="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).entries.length" "$repo/drizzle/meta/_journal.json")"
  if [ "$applied" -ne "$expected" ]; then
    echo "FAIL: dump has $applied migrations applied, this checkout ships $expected (restore an older checkout, or run the app to migrate)" >&2
    exit 1
  fi
  echo "ok: $applied migrations applied (matches checkout)"
else
  echo "ok: $applied migrations applied (no journal to compare)"
fi

# 3. row counts of core tables (informational; compare with production by eye after a real restore)
for t in tenants users stores events orders; do
  if [ "$(psql_scratch -Atc "select to_regclass('public.$t') is not null")" = "t" ]; then
    echo "rows: $t = $(psql_scratch -Atc "select count(*) from public.$t")"
  fi
done
echo "restore-verify: PASSED for $(basename "$dump")"
