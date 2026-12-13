#!/usr/bin/env bash
# Sourced by backup.sh / restore-verify.sh. Turns a postgres:// URL into PG* environment variables so the
# password never appears on a command line (visible in `ps`). Prints nothing secret.
# usage: pgenv_from_url "<url>"   (exports PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE [PGSSLMODE])

pgenv_from_url() {
  local url="$1" parsed
  parsed="$(node --input-type=module -e '
    const u = new URL(process.argv[1]);
    if (!/^postgres(ql)?:$/.test(u.protocol)) { console.error("not a postgres URL"); process.exit(2); }
    const f = [u.hostname, u.port || "5432", decodeURIComponent(u.username), decodeURIComponent(u.password), decodeURIComponent(u.pathname.replace(/^\//, "")), u.searchParams.get("sslmode") ?? ""];
    process.stdout.write(f.join("\n"));
  ' "$url")" || { echo "ERROR: could not parse the database URL (value hidden)" >&2; return 2; }
  local IFS=$'\n'
  # shellcheck disable=SC2206
  local f=($parsed)
  export PGHOST="${f[0]}" PGPORT="${f[1]}" PGUSER="${f[2]}" PGPASSWORD="${f[3]}" PGDATABASE="${f[4]}"
  [ -n "${f[5]:-}" ] && export PGSSLMODE="${f[5]}"
  return 0
}

need_cmd() { command -v "$1" >/dev/null 2>&1 || { echo "ERROR: $1 not found in PATH" >&2; exit 2; }; }
