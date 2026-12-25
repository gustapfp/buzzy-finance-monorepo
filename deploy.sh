#!/bin/sh
# Runs on the VPS. pull-deploy.sh calls it with API_IMAGE and WEB_IMAGE set to a release's images.
set -eu
cd "$(dirname "$0")"

: "${API_IMAGE:?}" "${WEB_IMAGE:?}"
[ -f .env ] || { echo "Missing $(pwd)/.env (copy .env.example)"; exit 1; }

grep -v '^API_IMAGE=\|^WEB_IMAGE=' .env > .env.next || true
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\n' "$API_IMAGE" "$WEB_IMAGE" >> .env.next
mv .env.next .env
chmod 600 .env

docker compose pull api web
docker compose up -d --build --remove-orphans

api_call() {
  docker compose exec -T api node -e "
    fetch('http://localhost:8080$2', { method: '$1' })
      .then(async (r) => { console.log(r.status, await r.text()); process.exit(r.ok ? 0 : 1); })
      .catch(() => process.exit(1));
  "
}

echo "Waiting for the API..."
tries=0
until api_call GET /api/v1/status >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    docker compose logs --tail 50 api
    echo "API did not become healthy"
    exit 1
  fi
  sleep 2
done

echo "Applying migrations..."
api_call POST /api/v1/migrations

# The Caddyfile used to sit in this folder; compose now mounts ./caddy.
rm -f Caddyfile

echo "Reloading Caddy..."
tries=0
until docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; do
  tries=$((tries + 1))
  if [ "$tries" -ge 30 ]; then
    docker compose logs --tail 50 caddy
    echo "Caddy did not reload"
    exit 1
  fi
  sleep 2
done

docker image prune -f > /dev/null
echo "Deployed $API_IMAGE and $WEB_IMAGE"
