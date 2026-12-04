#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Off-Site SQLite Backup Script -> Google Cloud Storage (with 30-Day Retention)
# ==============================================================================
# - Performs WAL-safe online hot backup via `sqlite3 .backup`
# - Verifies database integrity via `PRAGMA integrity_check`
# - Compresses with `gzip -9` before uploading to private GCS bucket
# - Automatically prunes old local `app.db.bak*` and `out_linux_prev*` on VM
#   ONLY AFTER verifying the off-site GCS upload succeeded.
# ==============================================================================

DATE_STR=$(date +"%Y-%m-%d_%H%M%S")
BACKUP_TMP_DIR="/tmp/sqlite_backups"
mkdir -p "$BACKUP_TMP_DIR"

# 1. Viriyah Agent Portal (register_form) -> Private GCS Bucket (30-day lifecycle on daily/)
VIRIYAH_BACKEND_DIR="/opt/register_form/dotnet/backend"
VIRIYAH_DB="${VIRIYAH_BACKEND_DIR}/app.db"
VIRIYAH_GCS_BUCKET="gs://viriyah-register-backups-86010b3e"
LOCAL_RETENTION_DAYS=2

viriyah_upload_ok=0

echo "[$(date -Iseconds)] === Starting Viriyah SQLite Off-Site Backup ==="
if [ -f "$VIRIYAH_DB" ]; then
    RAW_BAK="${BACKUP_TMP_DIR}/app_${DATE_STR}.db"
    GZ_BAK="${RAW_BAK}.gz"

    # Safe online hot-backup as www-data (preserves WAL/SHM ownership & captures WAL state cleanly)
    chmod 777 "$BACKUP_TMP_DIR"
    sudo -u www-data sqlite3 "$VIRIYAH_DB" ".timeout 10000" ".backup '${RAW_BAK}'"
    sudo chown "$(id -u):$(id -g)" "$RAW_BAK"

    # Verify SQLite integrity before compressing & uploading
    INTEGRITY=$(sqlite3 "$RAW_BAK" "PRAGMA integrity_check;")
    if [ "$INTEGRITY" != "ok" ]; then
        echo "[$(date -Iseconds)] ERROR: Integrity check failed: ${INTEGRITY}" >&2
        rm -f "$RAW_BAK"
        exit 1
    fi

    RAW_SIZE=$(du -h "$RAW_BAK" | cut -f1)
    gzip -9 -f "$RAW_BAK"
    GZ_SIZE=$(du -h "$GZ_BAK" | cut -f1)
    echo "[$(date -Iseconds)] Snapshot verified (ok): raw=${RAW_SIZE}, gzip=${GZ_SIZE}"

    # Upload dated compressed backup (auto-expired after 30 days by GCS lifecycle rule)
    gcloud storage cp "$GZ_BAK" "${VIRIYAH_GCS_BUCKET}/daily/app_${DATE_STR}.db.gz" --quiet
    # Overwrite latest snapshot pointer for quick DR restore
    gcloud storage cp "$GZ_BAK" "${VIRIYAH_GCS_BUCKET}/latest/app.db.gz" --quiet

    rm -f "$GZ_BAK"
    viriyah_upload_ok=1
    echo "[$(date -Iseconds)] Uploaded successfully to ${VIRIYAH_GCS_BUCKET}/daily/app_${DATE_STR}.db.gz"
else
    echo "[$(date -Iseconds)] WARNING: Viriyah DB not found at ${VIRIYAH_DB}"
fi

# 2. Automatic VM Cleanup of stale app.db.bak* & out_linux_prev* (only after GCS upload succeeds)
if [ "$viriyah_upload_ok" -eq 1 ]; then
    echo "[$(date -Iseconds)] Cleaning up local backups older than ${LOCAL_RETENTION_DAYS} days in ${VIRIYAH_BACKEND_DIR}..."
    sudo find "$VIRIYAH_BACKEND_DIR" -maxdepth 1 -type f -name "app.db.bak*" -mtime +"${LOCAL_RETENTION_DAYS}" -print -delete || true
    sudo find "$VIRIYAH_BACKEND_DIR" -maxdepth 1 -type d -name "out_linux_prev*" -mtime +"${LOCAL_RETENTION_DAYS}" -print -exec rm -rf {} + || true
    echo "[$(date -Iseconds)] Local VM cleanup completed."
fi

# 3. Preserve existing legacy backup for ${HOME}/app -> gs://koomtritong/sqlite-backups
APP_DIR="${HOME}/app"
LEGACY_GCS_BUCKET="gs://koomtritong/sqlite-backups"
if [ -d "$APP_DIR" ]; then
    shopt -s nullglob globstar
    db_files=("$APP_DIR"/**/*.db "$APP_DIR"/**/*.sqlite "$APP_DIR"/**/*.sqlite3)
    for db_path in "${db_files[@]}"; do
        if [ -f "$db_path" ]; then
            db_name=$(basename "$db_path")
            safe_backup_file="${BACKUP_TMP_DIR}/${db_name}.${DATE_STR}.bak"
            if command -v sqlite3 >/dev/null 2>&1; then
                sqlite3 "$db_path" ".timeout 5000" ".backup '$safe_backup_file'"
            else
                cp "$db_path" "$safe_backup_file"
            fi
            gcloud storage cp "$safe_backup_file" "${LEGACY_GCS_BUCKET}/${DATE_STR}/${db_name}" --quiet
            gcloud storage cp "$safe_backup_file" "${LEGACY_GCS_BUCKET}/latest/${db_name}" --quiet
            rm -f "$safe_backup_file"
            echo "[$(date -Iseconds)] Backed up legacy ${db_name} to ${LEGACY_GCS_BUCKET}"
        fi
    done
fi

# 4. Keep log file compact (max 2000 lines)
LOG_FILE="${HOME}/backup_sqlite.log"
if [ -f "$LOG_FILE" ] && [ "$(wc -l < "$LOG_FILE")" -gt 2000 ]; then
    tail -n 1000 "$LOG_FILE" > "${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

echo "[$(date -Iseconds)] === All SQLite Backups Completed Successfully ==="
