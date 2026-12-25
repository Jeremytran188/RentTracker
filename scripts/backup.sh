#!/usr/bin/env bash
# Run on a trusted backup host with libpq connection settings and an age public key.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGUSER:?}" "${PGDATABASE:?}" "${BACKUP_DIR:?}" "${AGE_RECIPIENT:?}"
export PGSSLMODE=verify-full
test -d "$BACKUP_DIR"
archive="$BACKUP_DIR/renttracker-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
partial=$(mktemp "$BACKUP_DIR/.renttracker.XXXXXXXX")
trap 'rm -f -- "$partial"' EXIT
pg_dump --no-password --format=custom --schema=public --schema=auth |
  age --recipient "$AGE_RECIPIENT" > "$partial"
test -s "$partial"
ln "$partial" "$archive"
printf 'Saved %s\n' "$archive"
