#!/usr/bin/env bash
set -euo pipefail

# Zero-cost compressed PostgreSQL backup with 14-day retention rotation.
BACKUP_DIR="${BACKUP_DIR:-./backups}"
CONTAINER_NAME="${CONTAINER_NAME:-garmin-fit-postgres-prod}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-garmin_fit_analytics}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "${BACKUP_DIR}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/garmin_fit_${TIMESTAMP}.sql.gz"

echo "[backup] Dumping ${POSTGRES_DB} from ${CONTAINER_NAME}..."
docker exec -t "${CONTAINER_NAME}" pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists \
  | gzip -9 > "${OUT_FILE}"

echo "[backup] Written ${OUT_FILE}"
find "${BACKUP_DIR}" -type f -name 'garmin_fit_*.sql.gz' -mtime "+${RETENTION_DAYS}" -delete
echo "[backup] Pruned backups older than ${RETENTION_DAYS} days."
