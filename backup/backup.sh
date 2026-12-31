#!/bin/sh
# Dumps the database, encrypts it, uploads it, then deletes uploads older than BACKUP_KEEP_DAYS.
. /usr/local/bin/common.sh

name="$(date -u +%Y-%m-%dT%H%M%SZ).dump.gpg"
log "starting $name"

pg_dump --format=custom --no-owner \
  | gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" \
      --symmetric --cipher-algo AES256 \
  | rclone rcat "$REMOTE_DIR/$name"

log "uploaded $name"

rclone delete --min-age "${BACKUP_KEEP_DAYS}d" "$REMOTE_DIR"
log "removed backups older than $BACKUP_KEEP_DAYS days"
