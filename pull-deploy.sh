#!/bin/sh
# Runs on the VPS every 2 minutes (systemd/buzzy-deploy.timer). Installs the release that CI
# published on the `production` branch: that branch holds only this folder, and its commit
# message is the main commit the images were built from.
set -eu
cd "$(dirname "$0")"

REPO_URL=https://github.com/gustapfp/buzzy-finance-monorepo.git
IMAGES=ghcr.io/gustapfp/buzzy-finance

# In braces so the shell reads it all first: installing a release replaces this file.
{
  [ -d .release ] || git init -q --bare .release
  git -C .release fetch -q --depth 1 "$REPO_URL" production
  commit="$(git -C .release rev-parse FETCH_HEAD)"
  sha="$(git -C .release log -1 --format=%s "$commit")"

  if ! printf '%s\n' "$sha" | grep -Eqx '[0-9a-f]{40}'; then
    echo "The production branch does not name a release: $sha"
    exit 1
  fi
  [ "$sha" != "$(cat .deployed 2>/dev/null || true)" ] || exit 0

  echo "Installing $sha"
  git -C .release archive -o release.tar "$commit"
  tar -xf .release/release.tar
  API_IMAGE="$IMAGES-api:$sha" WEB_IMAGE="$IMAGES-web:$sha" ./deploy.sh

  # Only a release that deploy.sh finished counts; a failed one is tried again on the next run.
  echo "$sha" > .deployed
  exit 0
}
