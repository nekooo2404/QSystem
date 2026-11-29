#!/usr/bin/env bash
# QSystem Automated PostgreSQL Logical Backup (Section 9.2)
# - Runs pg_dump --format=custom --no-owner --no-acl with compression
# - Emits SHA-256 checksum & JSON metadata manifest
# - Optionally uploads to S3-compatible storage (AWS CLI / mc)
# - Prunes local backups older than RETENTION_DAYS (default: 30)
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/qsystem/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
PG_DUMP_URL="${PG_DUMP_URL:-${RLS_OWNER_URL:-${DATABASE_URL:-}}}"
S3_BACKUP_URI="${S3_BACKUP_URI:-}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [[ -z "${PG_DUMP_URL}" ]]; then
  echo "ERROR: Set PG_DUMP_URL (or RLS_OWNER_URL) to a backup-capable PostgreSQL URI." >&2
  exit 1
fi

PG_DUMP_URL="${PG_DUMP_URL%%\?*}"

mkdir -p "${BACKUP_DIR}"
DUMP_FILE="${BACKUP_DIR}/qsystem_${TIMESTAMP}.dump"
SHA_FILE="${DUMP_FILE}.sha256"
META_FILE="${DUMP_FILE}.meta.json"

START_TS="$(date +%s)"
echo "[pg-backup] Starting backup at ${TIMESTAMP} -> ${DUMP_FILE}"

pg_dump \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-acl \
  --file="${DUMP_FILE}" \
  "${PG_DUMP_URL}"

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${DUMP_FILE}" > "${SHA_FILE}"
else
  shasum -a 256 "${DUMP_FILE}" > "${SHA_FILE}"
fi

END_TS="$(date +%s)"
DURATION_SEC="$((END_TS - START_TS))"
SIZE_BYTES="$(wc -c < "${DUMP_FILE}" | tr -d ' ')"
CHECKSUM="$(awk '{print $1}' "${SHA_FILE}")"

cat > "${META_FILE}" <<EOF
{
  "timestampUtc": "${TIMESTAMP}",
  "file": "$(basename "${DUMP_FILE}")",
  "sizeBytes": ${SIZE_BYTES},
  "sha256": "${CHECKSUM}",
  "durationSeconds": ${DURATION_SEC}
}
EOF

echo "[pg-backup] Completed in ${DURATION_SEC}s (${SIZE_BYTES} bytes, sha256=${CHECKSUM})"

if [[ -n "${S3_BACKUP_URI}" ]]; then
  if command -v aws >/dev/null 2>&1; then
    echo "[pg-backup] Uploading to ${S3_BACKUP_URI}"
    aws s3 cp "${DUMP_FILE}" "${S3_BACKUP_URI%/}/$(basename "${DUMP_FILE}")"
    aws s3 cp "${SHA_FILE}" "${S3_BACKUP_URI%/}/$(basename "${SHA_FILE}")"
    aws s3 cp "${META_FILE}" "${S3_BACKUP_URI%/}/$(basename "${META_FILE}")"
  elif command -v mc >/dev/null 2>&1; then
    echo "[pg-backup] Mirroring via mc to ${S3_BACKUP_URI}"
    mc cp "${DUMP_FILE}" "${SHA_FILE}" "${META_FILE}" "${S3_BACKUP_URI%/}/"
  else
    echo "WARNING: S3_BACKUP_URI set but neither aws nor mc CLI found; skipping remote upload." >&2
  fi
fi

echo "[pg-backup] Pruning local backups older than ${RETENTION_DAYS} days"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'qsystem_*.dump*' -mtime "+${RETENTION_DAYS}" -delete
echo "[pg-backup] Done."
