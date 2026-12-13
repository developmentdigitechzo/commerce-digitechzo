#!/usr/bin/env bash
# PostgreSQL backup for DigiTechzo Commerce. Host-agnostic: needs only pg_dump/pg_restore (PostgreSQL client tools)
# and node (already required by the app). No cloud storage and no scheduler are configured here; see docs/RUNBOOK.md.
#
#   DATABASE_URL=postgres://user:pw@host:5432/db  scripts/backup.sh
#
# Environment:
#   DATABASE_URL         source database (required; the password is passed to pg_dump through PGPASSWORD, not argv)
#   BACKUP_DIR           where dumps go (default ./backups; created with mode 700)
#   BACKUP_RETAIN_DAYS   delete dumps older than this many days (default 14); 0 disables pruning
#   BACKUP_MIN_KEEP      never prune below this many newest dumps (default 3)
#
# Output: $BACKUP_DIR/dtz-<UTC timestamp>.dump (custom format, compressed) + .sha256. The dump is checked with
# `pg_restore --list` before the script reports success. A backup in the SAME place as the database is not a backup:
# copy BACKUP_DIR to a separate location (decision pending, BL-PLT-10).
set -euo pipefail
umask 077
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib-pgenv.sh
. "$here/lib-pgenv.sh"
need_cmd pg_dump; need_cmd pg_restore; need_cmd node; need_cmd sha256sum

: "${DATABASE_URL:?DATABASE_URL is required (postgres://...)}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_RETAIN_DAYS="${BACKUP_RETAIN_DAYS:-14}"
BACKUP_MIN_KEEP="${BACKUP_MIN_KEEP:-3}"
case "$BACKUP_RETAIN_DAYS$BACKUP_MIN_KEEP" in *[!0-9]*) echo "ERROR: BACKUP_RETAIN_DAYS and BACKUP_MIN_KEEP must be whole numbers" >&2; exit 2;; esac

pgenv_from_url "$DATABASE_URL"
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$BACKUP_DIR/dtz-$stamp.dump"
tmp="$final.partial"
trap 'rm -f "$tmp"' EXIT

echo "backup: dumping database '$PGDATABASE' on $PGHOST:$PGPORT ..."
# --no-owner/--no-privileges: restorable by any role into a fresh database.
pg_dump --format=custom --compress=6 --no-owner --no-privileges --lock-wait-timeout=60000 --file="$tmp"
pg_restore --list "$tmp" >/dev/null   # fails (and keeps nothing) if the archive is unreadable
mv "$tmp" "$final"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$final")" > "$(basename "$final").sha256" )
size="$(wc -c < "$final" | tr -d ' ')"
echo "backup: wrote $final ($size bytes), checksum $(cut -d' ' -f1 "$final.sha256" | cut -c1-16)..."

if [ "$BACKUP_RETAIN_DAYS" -gt 0 ]; then
  # newest first; keep the newest BACKUP_MIN_KEEP regardless of age
  mapfile -t all < <(ls -1t "$BACKUP_DIR"/dtz-*.dump 2>/dev/null || true)
  idx=0
  for f in "${all[@]}"; do
    idx=$((idx + 1))
    [ "$idx" -le "$BACKUP_MIN_KEEP" ] && continue
    if [ -n "$(find "$f" -mtime +"$BACKUP_RETAIN_DAYS" -print 2>/dev/null)" ]; then
      rm -f "$f" "$f.sha256"
      echo "backup: pruned $(basename "$f") (older than $BACKUP_RETAIN_DAYS days)"
    fi
  done
fi
echo "backup: done. Next: scripts/restore-verify.sh to prove this dump restores."
