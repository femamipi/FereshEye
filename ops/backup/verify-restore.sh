#!/usr/bin/env bash
set -euo pipefail

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_FILE:?BACKUP_FILE is required}"

ALLOW_DATABASE_RESTORE=true \
  RESTORE_DATABASE_URL="${RESTORE_DATABASE_URL}" \
  BACKUP_FILE="${BACKUP_FILE}" \
  "$(dirname "$0")/restore-postgres.sh"

psql "${RESTORE_DATABASE_URL}" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_extension WHERE extname = 'postgis') THEN
    RAISE EXCEPTION 'PostGIS extension missing after restore';
  END IF;
  IF to_regclass('public.properties') IS NULL OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'Required production tables missing after restore';
  END IF;
END
$$;
SQL
