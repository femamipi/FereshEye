#!/usr/bin/env bash
set -euo pipefail

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_FILE:?BACKUP_FILE is required}"

if [[ "${ALLOW_DATABASE_RESTORE:-false}" != "true" ]]; then
  echo "Refusing restore without ALLOW_DATABASE_RESTORE=true" >&2
  exit 64
fi
if [[ ! -f "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Backup or checksum file is missing" >&2
  exit 66
fi

expected_checksum="$(tr -d '[:space:]' <"${BACKUP_FILE}.sha256")"
if command -v sha256sum >/dev/null 2>&1; then
  actual_checksum="$(sha256sum "${BACKUP_FILE}" | awk '{print $1}')"
else
  actual_checksum="$(shasum -a 256 "${BACKUP_FILE}" | awk '{print $1}')"
fi
if [[ -z "${expected_checksum}" || "${actual_checksum}" != "${expected_checksum}" ]]; then
  echo "Backup checksum verification failed" >&2
  exit 65
fi
pg_restore --list "${BACKUP_FILE}" >/dev/null
existing_tables="$(
  psql "${RESTORE_DATABASE_URL}" -Atv ON_ERROR_STOP=1 -c \
    "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema');"
)"
if [[ "${existing_tables}" != "0" ]]; then
  echo "Restore target must be an empty isolated database" >&2
  exit 64
fi
pg_restore --dbname="${RESTORE_DATABASE_URL}" --no-owner --no-acl --exit-on-error "${BACKUP_FILE}"
psql "${RESTORE_DATABASE_URL}" -v ON_ERROR_STOP=1 -c \
  "SELECT 1 FROM schema_migrations ORDER BY id DESC LIMIT 1" >/dev/null
