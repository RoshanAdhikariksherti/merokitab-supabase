#!/usr/bin/env bash
# Offline validation for the Supabase migrations, with no Supabase project and no
# credentials. It builds a throwaway Postgres cluster, stands in the few objects
# Supabase owns (auth.users and anon/authenticated/service_role),
# applies every migration in order, runs the behavioural suite, then proves the
# dump/restore round-trip preserves the grants.
#
#   PG_BIN=/path/to/postgres/bin ./supabase/tests/offline/run.sh
#
# Defaults: auto-detects psql/initdb on PATH, otherwise tries the standard Windows,
# macOS and Linux install locations. Requires Postgres 15+. The cluster binds to
# 127.0.0.1 only, uses trust auth for that socket, and is deleted on exit.

set -uo pipefail

# Force UTF8 end-to-end. On a cluster whose initdb default encoding is a Windows code page
# (e.g. WIN1252), migrations that contain non-ASCII literals such as the 🌱 seed emoji in
# 20261029000008_catalog_rpc.sql abort with "character ... has no equivalent in encoding
# WIN1252". initdb -E UTF8 --locale=C makes the database UTF8; PGCLIENTENCODING=UTF8 makes the
# psql client match. Harmless on environments that already default to UTF8.
export PGCLIENTENCODING=UTF8

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
PORT=${MK_PORT:-5433}
WORK=$(mktemp -d "${TMPDIR:-/tmp}/mk-offline-validate.XXXXXX")
DATA="$WORK/data"
LOG="$WORK/postgres.log"
SRC_DB=mkvalidate
DST_DB=mkrestored
SINGLE_DB=mksingle
FAILED=0

find_bin() {
  if [ -n "${PG_BIN:-}" ]; then echo "$PG_BIN"; return; fi
  if command -v psql >/dev/null 2>&1; then dirname "$(command -v psql)"; return; fi
  for candidate in "/c/Program Files/PostgreSQL/18/bin" "/c/Program Files/PostgreSQL/17/bin" \
                   "/Applications/Postgres.app/Contents/Versions/latest/bin" \
                   "/usr/lib/postgresql/17/bin" "/usr/pgsql-17/bin"; do
    if [ -x "$candidate/psql" ] || [ -x "$candidate/psql.exe" ]; then echo "$candidate"; return; fi
  done
  echo "no Postgres binaries found; set PG_BIN=/path/to/postgres/bin" >&2
  exit 1
}

BIN=$(find_bin)
EXE=""
[ -x "$BIN/psql.exe" ] && EXE=".exe"
echo "using Postgres binaries in $BIN"

call() { local tool=$1; shift; "$BIN/$tool$EXE" "$@"; }
admin() { call psql -h 127.0.0.1 -p "$PORT" -U postgres "$@"; }

fail() { echo "FAIL: $1"; FAILED=1; }

# Any ERROR line is a failure: the cluster is always fresh here, so even "already
# exists" means something is genuinely wrong.
check_output() {
  local label=$1 file=$2
  if grep -q "ERROR:" "$file"; then
    fail "$label reported errors"
    grep "ERROR:" "$file" | head -8
    return 1
  fi
  return 0
}

cleanup() {
  call pg_ctl -D "$DATA" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "--- initdb (UTF8, trust auth, 127.0.0.1 only, wal_level=logical) ---"
call initdb -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C > "$WORK/initdb.log" 2>&1 ||
  { fail "initdb failed"; tail -12 "$WORK/initdb.log"; exit 1; }
call pg_ctl -D "$DATA" -l "$LOG" -o "-p $PORT -c listen_addresses=127.0.0.1 -c wal_level=logical" start >/dev/null ||
  { fail "cluster did not start"; tail -12 "$LOG"; exit 1; }
for _ in $(seq 1 40); do
  call pg_isready -h 127.0.0.1 -p "$PORT" >/dev/null 2>&1 && break
  sleep 0.5
done
call pg_isready -h 127.0.0.1 -p "$PORT" >/dev/null 2>&1 ||
  { fail "cluster not accepting connections"; tail -12 "$LOG"; exit 1; }

call createdb -h 127.0.0.1 -p "$PORT" -U postgres "$SRC_DB" || { fail "createdb"; exit 1; }

echo "--- Supabase stand-ins ---"
admin -q -v ON_ERROR_STOP=1 -d "$SRC_DB" -f "$REPO_ROOT/supabase/tests/offline/00_supabase_stubs.sql" \
  > "$WORK/stubs.log" 2>&1
check_output "stand-in objects" "$WORK/stubs.log" || exit 1

echo "--- migrations ---"
for file in "$REPO_ROOT"/supabase/migrations/20*.sql; do
  printf '  %s\n' "$(basename "$file")"
  admin -q -v ON_ERROR_STOP=1 -d "$SRC_DB" -f "$file" > "$WORK/mig.log" 2>&1
  check_output "$(basename "$file")" "$WORK/mig.log" || exit 1
done

echo "--- behavioural suite (migrated database) ---"
suite() { admin -v ON_ERROR_STOP=1 -d "$1" -f "$REPO_ROOT/supabase/tests/rls_integrity.sql"; }
suite "$SRC_DB" > "$WORK/suite-src.log" 2>&1
check_output "suite on migrated database" "$WORK/suite-src.log" || { grep "ERROR:" "$WORK/suite-src.log" | head -3; exit 1; }
grep "NOTICE:  PASS" "$WORK/suite-src.log" | sed 's/.*NOTICE:  //'
passes=$(grep -c "NOTICE:  PASS" "$WORK/suite-src.log")

echo "--- dump / restore drill ---"
call pg_dump -h 127.0.0.1 -p "$PORT" -U postgres --format=plain "$SRC_DB" 2>"$WORK/dump.err" | gzip -9 > "$WORK/dump.sql.gz"
if [ ! -s "$WORK/dump.sql.gz" ]; then fail "pg_dump produced nothing"; cat "$WORK/dump.err"; exit 1; fi
gzip --test "$WORK/dump.sql.gz" || { fail "dump is not a valid gzip stream"; exit 1; }
gzip -dc "$WORK/dump.sql.gz" | tail -5 | grep -q "PostgreSQL database dump complete" ||
  { fail "dump has no completion footer"; exit 1; }
grants=$(gzip -dc "$WORK/dump.sql.gz" | grep -cE "^(GRANT|REVOKE)")
echo "  dump holds $grants GRANT/REVOKE statements"
if [ "$grants" -lt 200 ]; then
  fail "grants are missing from the dump - a restore would lock out every client role"
  exit 1
fi

call createdb -h 127.0.0.1 -p "$PORT" -U postgres "$DST_DB" || { fail "createdb restore target"; exit 1; }
gzip -dc "$WORK/dump.sql.gz" | admin -q -d "$DST_DB" > "$WORK/restore.log" 2>&1
check_output "restore" "$WORK/restore.log" || exit 1

echo "--- behavioural suite (restored database) ---"
suite "$DST_DB" > "$WORK/suite-dst.log" 2>&1
check_output "suite on restored database" "$WORK/suite-dst.log" || exit 1
dst_passes=$(grep -c "NOTICE:  PASS" "$WORK/suite-dst.log")
if [ "$dst_passes" -ne "$passes" ]; then
  fail "restored database passed $dst_passes of $passes assertions"
  diff <(grep "NOTICE:  PASS" "$WORK/suite-src.log") <(grep "NOTICE:  PASS" "$WORK/suite-dst.log")
  exit 1
fi

echo "--- single-file install (complete_schema.sql) ---"
SINGLE="$REPO_ROOT/supabase/complete_schema.sql"
bash "$REPO_ROOT/supabase/build-complete-schema.sh" > "$WORK/complete.generated.sql"
if [ ! -f "$SINGLE" ]; then
  fail "supabase/complete_schema.sql is missing - run npm run supabase:complete"; exit 1
fi
if ! diff -q "$SINGLE" "$WORK/complete.generated.sql" > /dev/null; then
  fail "supabase/complete_schema.sql is stale - run npm run supabase:complete"; exit 1
fi

call createdb -h 127.0.0.1 -p "$PORT" -U postgres "$SINGLE_DB" || { fail "createdb single-file target"; exit 1; }
admin -q -v ON_ERROR_STOP=1 -d "$SINGLE_DB" -f "$REPO_ROOT/supabase/tests/offline/00_supabase_stubs.sql" \
  > "$WORK/stubs-single.log" 2>&1
check_output "stand-in objects (single-file install)" "$WORK/stubs-single.log" || exit 1
admin -q -v ON_ERROR_STOP=1 -d "$SINGLE_DB" -f "$SINGLE" > "$WORK/single.log" 2>&1
check_output "complete_schema.sql" "$WORK/single.log" || exit 1

suite "$SINGLE_DB" > "$WORK/suite-single.log" 2>&1
check_output "suite on single-file install" "$WORK/suite-single.log" || exit 1
single_passes=$(grep -c "NOTICE:  PASS" "$WORK/suite-single.log")
if [ "$single_passes" -ne "$passes" ]; then
  fail "single-file install passed $single_passes of $passes assertions"
  diff <(grep "NOTICE:  PASS" "$WORK/suite-src.log") <(grep "NOTICE:  PASS" "$WORK/suite-single.log")
  exit 1
fi

echo
echo "inventory:"
admin -q -d "$SRC_DB" -At -c "select '  ' ||
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')) || ' relations, ' ||
 (select count(*) from pg_policies) || ' policies, ' ||
 (select count(*) from pg_constraint where contype='c') || ' check constraints, ' ||
 (select count(*) from pg_constraint where contype='f') || ' foreign keys, ' ||
 (select count(*) from pg_indexes where schemaname='public') || ' indexes'"

if [ "$FAILED" -ne 0 ]; then
  echo "RESULT: failed"
  exit 1
fi
echo "RESULT: $passes/$passes assertions pass on the migrated database, the restored copy and the single-file install"
