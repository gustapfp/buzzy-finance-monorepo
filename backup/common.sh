#!/bin/sh
# Shared setup for backup.sh and restore.sh. rclone reads the remote "backup" from these variables.
set -eu
set -o pipefail

export RCLONE_CONFIG_BACKUP_TYPE=s3
export RCLONE_CONFIG_BACKUP_PROVIDER=Cloudflare
export RCLONE_CONFIG_BACKUP_ENDPOINT="$BACKUP_S3_ENDPOINT"
export RCLONE_CONFIG_BACKUP_REGION="$BACKUP_S3_REGION"
export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
# R2 tokens scoped to one bucket cannot list or create buckets, which rclone otherwise tries.
export RCLONE_CONFIG_BACKUP_NO_CHECK_BUCKET=true

REMOTE_DIR="backup:$BACKUP_S3_BUCKET/postgres"
PASSPHRASE_FILE=/run/backup-passphrase

log() {
  echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
}
