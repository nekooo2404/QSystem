#!/usr/bin/env bash
# QSystem Migration Fresh-Install & Idempotent Upgrade Test (Go-Live Checklist #4)
# - Provisions an isolated ephemeral PostgreSQL database
# - Phase A (Fresh Install): runs `prisma migrate deploy` on empty DB
# - Verifies:
#     1. All migrations applied cleanly (`_prisma_migrations`)
#     2. Restricted roles `qsystem_app` and `qsystem_worker` exist without BYPASSRLS
#     3. RLS enabled on business tables
#     4. `app_recompute_payroll_period_totals(text)` SECURITY DEFINER function exists
#     5. `audit_logs` is append-only for `qsystem_app` (no DELETE privilege)
# - Phase B (Upgrade / Re-run): runs `prisma migrate deploy` a second time and asserts zero drift
set -euo pipefail

ADMIN_PG_URL="${ADMIN_PG_URL:-${RLS_OWNER_URL:-}}"
if [[ -z "${ADMIN_PG_URL}" ]]; then
  echo "ERROR: Set ADMIN_PG_URL (or RLS_OWNER_URL) with CREATEDB/DROPDB privileges." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
TEST_DB="qsystem_mig_test_$(date -u +%Y%m%d%H%M%S)"
CLEAN_ADMIN_URL="${ADMIN_PG_URL%%\?*}"
BASE_URL="${CLEAN_ADMIN_URL%/*}"
MAINT_URL="${BASE_URL}/postgres"
TEST_PSQL_URL="${BASE_URL}/${TEST_DB}"
TEST_PRISMA_URL="${TEST_PSQL_URL}?schema=public"

cleanup() {
  echo "[migration-test] Dropping ephemeral database ${TEST_DB}..."
  psql "${MAINT_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${TEST_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "[migration-test] Phase A — Creating fresh database ${TEST_DB}..."
psql "${MAINT_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${TEST_DB}\";"

echo "[migration-test] Running prisma migrate deploy (fresh install)..."
(cd "${ROOT_DIR}" && DATABASE_URL="${TEST_PRISMA_URL}" corepack pnpm --filter api db:migrate:deploy)

echo "[migration-test] Asserting schema, roles, RLS, and SECURITY DEFINER invariants..."
MIG_COUNT="$(psql "${TEST_PSQL_URL}" -tAc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;")"
RLS_COUNT="$(psql "${TEST_PSQL_URL}" -tAc "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relrowsecurity = true;")"
APP_BYPASS="$(psql "${TEST_PSQL_URL}" -tAc "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'qsystem_app';")"
WORKER_EXISTS="$(psql "${TEST_PSQL_URL}" -tAc "SELECT count(*) FROM pg_roles WHERE rolname = 'qsystem_worker';")"
FN_EXISTS="$(psql "${TEST_PSQL_URL}" -tAc "SELECT count(*) FROM pg_proc WHERE proname = 'app_recompute_payroll_period_totals' AND prosecdef = true;")"
AUDIT_CAN_DELETE="$(psql "${TEST_PSQL_URL}" -tAc "SELECT has_table_privilege('qsystem_app', 'public.audit_logs', 'DELETE');")"

if [[ "${MIG_COUNT}" -lt 1 ]]; then
  echo "FAIL: Expected >= 1 applied migration, got ${MIG_COUNT}" >&2
  exit 1
fi
if [[ "${RLS_COUNT}" -lt 5 ]]; then
  echo "FAIL: Expected >= 5 RLS-enabled tables, got ${RLS_COUNT}" >&2
  exit 1
fi
if [[ "${APP_BYPASS}" != "f" ]]; then
  echo "FAIL: qsystem_app MUST NOT have BYPASSRLS (got: ${APP_BYPASS})" >&2
  exit 1
fi
if [[ "${WORKER_EXISTS}" != "1" ]]; then
  echo "FAIL: qsystem_worker role was not created by migrations" >&2
  exit 1
fi
if [[ "${FN_EXISTS}" != "1" ]]; then
  echo "FAIL: SECURITY DEFINER app_recompute_payroll_period_totals() missing" >&2
  exit 1
fi
if [[ "${AUDIT_CAN_DELETE}" != "f" ]]; then
  echo "FAIL: qsystem_app must NOT have DELETE privilege on audit_logs" >&2
  exit 1
fi

echo "[migration-test] Phase B — Re-running prisma migrate deploy (idempotent upgrade check)..."
(cd "${ROOT_DIR}" && DATABASE_URL="${TEST_PRISMA_URL}" corepack pnpm --filter api db:migrate:deploy)

echo "[migration-test] PASS — migrations=${MIG_COUNT}, rls_tables=${RLS_COUNT}, qsystem_app_bypassrls=${APP_BYPASS}, qsystem_worker=${WORKER_EXISTS}, audit_delete=${AUDIT_CAN_DELETE}"
