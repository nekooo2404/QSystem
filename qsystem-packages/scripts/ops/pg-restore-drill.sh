#!/usr/bin/env bash
# QSystem Automated PostgreSQL Restore Drill (Section 9.2 — RTO <= 30m verification)
# - Verifies SHA-256 checksum of the target .dump file
# - Creates an isolated ephemeral database (qsystem_restore_drill_<ts>)
# - Runs pg_restore --no-owner --no-acl --exit-on-error
# - Verifies schema integrity: _prisma_migrations count, RLS-enabled table count, core tables
# - Drops ephemeral database cleanly on exit and prints RTO elapsed seconds
set -euo pipefail

DUMP_FILE="${1:-}"
ADMIN_PG_URL="${ADMIN_PG_URL:-${RLS_OWNER_URL:-}}"
RTO_TARGET_SECONDS="${RTO_TARGET_SECONDS:-1800}"

if [[ -z "${DUMP_FILE}" || ! -f "${DUMP_FILE}" ]]; then
  echo "Usage: ADMIN_PG_URL=postgresql://... $0 /path/to/qsystem_YYYYMMDDTHHMMSSZ.dump" >&2
  exit 1
fi

if [[ -z "${ADMIN_PG_URL}" ]]; then
  echo "ERROR: Set ADMIN_PG_URL (or RLS_OWNER_URL) with CREATEDB/DROPDB privileges on scratch server." >&2
  exit 1
fi

SHA_FILE="${DUMP_FILE}.sha256"
if [[ -f "${SHA_FILE}" ]]; then
  echo "[restore-drill] Verifying SHA-256 checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "${SHA_FILE}"
  else
    shasum -a 256 -c "${SHA_FILE}"
  fi
else
  echo "[restore-drill] WARNING: No ${SHA_FILE} sidecar found; skipping checksum verification."
fi

DRILL_DB="qsystem_restore_drill_$(date -u +%Y%m%d%H%M%S)"
CLEAN_ADMIN_URL="${ADMIN_PG_URL%%\?*}"
BASE_URL="${CLEAN_ADMIN_URL%/*}"
MAINT_URL="${BASE_URL}/postgres"
DRILL_URL="${BASE_URL}/${DRILL_DB}"

cleanup() {
  echo "[restore-drill] Dropping ephemeral database ${DRILL_DB}..."
  psql "${MAINT_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${DRILL_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
}
trap cleanup EXIT

START_TS="$(date +%s)"
echo "[restore-drill] Creating ephemeral database ${DRILL_DB}..."
psql "${MAINT_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${DRILL_DB}\";"

echo "[restore-drill] Restoring ${DUMP_FILE}..."
pg_restore \
  --dbname="${DRILL_URL}" \
  --no-owner \
  --no-acl \
  --exit-on-error \
  "${DUMP_FILE}"

echo "[restore-drill] Running schema & RLS integrity assertions..."
MIGRATIONS_COUNT="$(psql "${DRILL_URL}" -tAc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;")"
RLS_TABLES_COUNT="$(psql "${DRILL_URL}" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relrowsecurity = true;")"
USERS_COUNT="$(psql "${DRILL_URL}" -tAc "SELECT count(*) FROM users;")"

if [[ "${MIGRATIONS_COUNT}" -lt 1 ]]; then
  echo "ERROR: Expected >= 1 applied Prisma migration, got ${MIGRATIONS_COUNT}" >&2
  exit 1
fi

if [[ "${RLS_TABLES_COUNT}" -lt 1 ]]; then
  echo "ERROR: Expected >= 1 RLS-enabled table, got ${RLS_TABLES_COUNT}" >&2
  exit 1
fi

END_TS="$(date +%s)"
ELAPSED="$((END_TS - START_TS))"

echo "[restore-drill] PASS — migrations=${MIGRATIONS_COUNT}, rls_tables=${RLS_TABLES_COUNT}, users=${USERS_COUNT}, rto_seconds=${ELAPSED}/${RTO_TARGET_SECONDS}"

if [[ "${ELAPSED}" -gt "${RTO_TARGET_SECONDS}" ]]; then
  echo "ERROR: Restore drill exceeded RTO target (${ELAPSED}s > ${RTO_TARGET_SECONDS}s)" >&2
  exit 1
fi
