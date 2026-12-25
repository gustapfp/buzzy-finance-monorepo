# Same major version as the postgres service, so pg_dump and pg_restore match the server.
FROM postgres:16-alpine
RUN apk add --no-cache rclone gnupg
COPY common.sh entrypoint.sh backup.sh restore.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/*.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
