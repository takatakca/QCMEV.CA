#!/usr/bin/env bash
# Restore drill: prove a QCMEV backup can be restored, without touching the live database.
#
#   scripts/db-restore-check.sh BACKUP.dump [--strict]
#
# 1. checks BACKUP.dump against BACKUP.dump.sha256;
# 2. restores it into a throw-away database (qcmev_restore_check_<pid>) on the same PostgreSQL server;
# 3. compares with the live database: same tables, same applied Prisma migrations (names and checksums), and row
#    counts per table — reported; required equal only with --strict (a quiet database, as in CI);
# 4. drops the throw-away database, whatever happened.
# Same QCMEV_PG_MODE / QCMEV_PG_CONTAINER / PG* settings as scripts/db-backup.sh. Exit 0 only when the drill passes.
set -euo pipefail

dump="${1:?usage: scripts/db-restore-check.sh BACKUP.dump [--strict]}"
strict="${2:-}"
mode="${QCMEV_PG_MODE:-compose}"
scratch="qcmev_restore_check_$$"

pg() {
  case "$mode" in
    compose)   docker compose exec -T postgres "$@" ;;
    container) docker exec -i "${QCMEV_PG_CONTAINER:?set QCMEV_PG_CONTAINER}" "$@" ;;
    local)     "$@" ;;
    *) echo "QCMEV_PG_MODE must be compose, container or local" >&2; exit 2 ;;
  esac
}
if [ "$mode" = local ]; then
  user="${PGUSER:?set PGUSER}"; live="${PGDATABASE:?set PGDATABASE}"
else
  # shellcheck disable=SC2016
  user="$(pg sh -c 'printf %s "$POSTGRES_USER"')"; live="$(pg sh -c 'printf %s "$POSTGRES_DB"')"
fi
case "$scratch" in "$live") echo "refusing: scratch name equals the live database" >&2; exit 2 ;; esac
psql_on() { local db="$1"; shift; pg psql -X -v ON_ERROR_STOP=1 -At -U "$user" -d "$db" "$@"; }

# 1. Integrity
if [ -f "$dump.sha256" ]; then
  ( cd "$(dirname "$dump")" && sha256sum --check --status "$(basename "$dump").sha256" ) \
    || { echo "FAIL  checksum does not match $dump.sha256" >&2; exit 1; }
  echo "PASS  checksum $(cut -d' ' -f1 < "$dump.sha256")"
else
  echo "FAIL  no $dump.sha256 next to the dump" >&2; exit 1
fi

cleanup() { psql_on postgres -c "DROP DATABASE IF EXISTS \"$scratch\"" >/dev/null 2>&1 || true; }
trap cleanup EXIT

# 2. Restore into the throw-away database
psql_on postgres -c "CREATE DATABASE \"$scratch\"" >/dev/null
pg pg_restore -U "$user" -d "$scratch" --no-owner --no-privileges --exit-on-error < "$dump"
echo "PASS  restored into $scratch"

# 3. Compare
counts_sql="SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
            FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"
migrations_sql="SELECT migration_name || ' ' || checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1"

live_counts="$(psql_on "$live" -F ' ' -c "$counts_sql")"
restored_counts="$(psql_on "$scratch" -F ' ' -c "$counts_sql")"
live_migrations="$(psql_on "$live" -c "$migrations_sql")"
restored_migrations="$(psql_on "$scratch" -c "$migrations_sql")"

status=0
if [ "$(cut -d' ' -f1 <<<"$live_counts")" = "$(cut -d' ' -f1 <<<"$restored_counts")" ]; then
  echo "PASS  same $(wc -l <<<"$live_counts") tables"
else
  echo "FAIL  table lists differ"; diff <(cut -d' ' -f1 <<<"$live_counts") <(cut -d' ' -f1 <<<"$restored_counts") || true; status=1
fi
if [ -n "$live_migrations" ] && [ "$live_migrations" = "$restored_migrations" ]; then
  echo "PASS  same $(wc -l <<<"$live_migrations") applied migrations (names and checksums)"
else
  echo "FAIL  applied migrations differ"; status=1
fi
echo "      rows per table (live / restored):"
join <(sort <<<"$live_counts") <(sort <<<"$restored_counts") | while read -r table a b; do
  printf '      %-32s %8s %8s%s\n' "$table" "$a" "$b" "$([ "$a" = "$b" ] || echo '  ≠')"
done
if [ "$live_counts" = "$restored_counts" ]; then
  echo "PASS  identical row counts"
elif [ "$strict" = --strict ]; then
  echo "FAIL  row counts differ (--strict)"; status=1
else
  echo "NOTE  row counts differ: normal if sales were recorded after the dump; rerun on a quiet database to compare"
fi

[ "$status" -eq 0 ] && echo "RESTORE DRILL PASSED · $dump" || echo "RESTORE DRILL FAILED · $dump"
exit "$status"
