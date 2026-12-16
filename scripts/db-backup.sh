#!/usr/bin/env bash
# Back up the QCMEV PostgreSQL database (pg_dump custom format) with a SHA-256 file next to it.
#
#   scripts/db-backup.sh [OUTPUT_DIR]                     default: ./backups
#
# Where the database runs (QCMEV_PG_MODE):
#   compose   (default) the `postgres` service of docker-compose.yml, from the directory holding it
#   container QCMEV_PG_CONTAINER=<name> — the PostgreSQL container on the Coolify server (docker ps)
#   local     pg_dump / psql on this machine, with the usual PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE
# The database name and user default to POSTGRES_DB / POSTGRES_USER (inside the container) or PGDATABASE / PGUSER.
#
# The dump is useless without PRIVATE_KEY_ENCRYPTION_KEY (device keys are encrypted with it): keep that key in the
# owner's vault, never next to the dump. Nothing is deleted here; rotate old files deliberately (docs/DEPLOYMENT.md).
set -euo pipefail
umask 077

out_dir="${1:-./backups}"
mode="${QCMEV_PG_MODE:-compose}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/qcmev-$stamp.dump"

pg() { # run a PostgreSQL client command where the database is; stdin/stdout pass through
  case "$mode" in
    compose)   docker compose exec -T postgres "$@" ;;
    container) docker exec -i "${QCMEV_PG_CONTAINER:?set QCMEV_PG_CONTAINER}" "$@" ;;
    local)     "$@" ;;
    *) echo "QCMEV_PG_MODE must be compose, container or local" >&2; exit 2 ;;
  esac
}

if [ "$mode" = local ]; then
  db="${PGDATABASE:?set PGDATABASE}"; user="${PGUSER:?set PGUSER}"
  pg pg_dump -U "$user" -d "$db" --format=custom --no-owner --no-privileges > "$file.partial"
else
  # shellcheck disable=SC2016  # expanded inside the container, where POSTGRES_* are defined
  pg sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' > "$file.partial"
fi

# A custom-format dump starts with PGDMP; an empty or truncated file must never look like a backup.
if [ ! -s "$file.partial" ] || [ "$(head -c 5 "$file.partial")" != "PGDMP" ]; then
  echo "pg_dump produced no valid archive; nothing kept" >&2
  rm -f "$file.partial"
  exit 1
fi
mv "$file.partial" "$file"
( cd "$out_dir" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256" )
echo "$file"
echo "size $(wc -c < "$file") bytes · sha256 $(cut -d' ' -f1 < "$file.sha256")" >&2
