#!/bin/sh
# Usage: restore.sh [backup-name|latest] [target-database]
#   restore.sh                          list the available backups
#   restore.sh latest restore_check     restore the newest backup into an existing scratch database
#   restore.sh 2026-12-04T030000Z.dump.gpg buzzy_finance
# Restoring into the live database replaces its tables: stop the api first.
. /usr/local/bin/common.sh

if [ "$#" -eq 0 ]; then
  rclone lsf "$REMOTE_DIR" | sort
  exit 0
fi

name="$1"
target="${2:-$PGDATABASE}"
if [ "$name" = "latest" ]; then
  name="$(rclone lsf "$REMOTE_DIR" | sort | tail -n 1)"
  [ -n "$name" ] || { log "no backups found"; exit 1; }
fi

log "restoring $name into $target"
rclone cat "$REMOTE_DIR/$name" \
  | gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" --decrypt \
  | pg_restore --clean --if-exists --no-owner --dbname "$target"
log "restored $name into $target"
