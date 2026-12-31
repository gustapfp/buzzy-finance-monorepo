#!/bin/sh
# Runs on the VPS, in the deploy folder: ./invite.sh person@example.com
# Calls the invite route from inside the api container, the only place it answers from.
set -eu
cd "$(dirname "$0")"

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
  echo "usage: $0 person@example.com" >&2
  exit 64
fi

docker compose exec -T -e INVITE_EMAIL="$1" api node -e "
  fetch('http://localhost:8080/api/v1/invitations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.INVITE_EMAIL }),
  })
    .then(async (r) => { console.log(r.status, await r.text()); process.exit(r.ok ? 0 : 1); })
    .catch((e) => { console.error(e.message); process.exit(1); });
"
