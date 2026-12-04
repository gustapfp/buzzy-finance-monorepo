#!/bin/sh
set -eu

umask 077
printf '%s' "$BACKUP_PASSPHRASE" > /run/backup-passphrase

# With arguments, run them once: `docker compose run --rm backup backup.sh` or `... restore.sh`.
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

# busybox crond starts jobs with an empty environment, so the job reloads ours from a file.
export -p | grep -E '^export (PG|BACKUP_)' > /run/backup.env
echo "$BACKUP_CRON . /run/backup.env && /usr/local/bin/backup.sh > /proc/1/fd/1 2>&1" > /etc/crontabs/root

echo "[backup] scheduled with cron '$BACKUP_CRON', keeping $BACKUP_KEEP_DAYS days"
exec crond -f -l 8
