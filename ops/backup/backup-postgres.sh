#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_DIRECTORY:?BACKUP_DIRECTORY is required}"

mkdir -p "${BACKUP_DIRECTORY}"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup="${BACKUP_DIRECTORY}/eagleeye-${timestamp}.dump"
temporary="${backup}.partial"
trap 'rm -f "${temporary}"' EXIT

pg_dump --dbname="${DATABASE_URL}" --format=custom --compress=9 --no-owner --no-acl \
  --file="${temporary}"
pg_restore --list "${temporary}" >/dev/null
mv "${temporary}" "${backup}"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${backup}" | awk '{print $1}' >"${backup}.sha256"
else
  shasum -a 256 "${backup}" | awk '{print $1}' >"${backup}.sha256"
fi

if [[ -n "${BACKUP_METRICS_FILE:-}" ]]; then
  printf 'eagleeye_backup_last_success_unixtime %s\n' "$(date +%s)" >"${BACKUP_METRICS_FILE}.tmp"
  mv "${BACKUP_METRICS_FILE}.tmp" "${BACKUP_METRICS_FILE}"
fi

printf '%s\n' "${backup}"
