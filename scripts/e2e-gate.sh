#!/bin/sh
# Remembers that the browser E2E suite passed on the code as it is now, so a pull request
# can be opened only after it did. `pnpm test:e2e` runs `record` when Playwright passes;
# the Claude Code hook in .claude/hooks/require-e2e.sh runs `check` before a PR is opened.
# The state is the commit plus a hash of uncommitted changes to tracked files, kept in
# .git, so any commit or edit after the run makes the check fail until E2E runs again.

set -eu

marker="$(git rev-parse --git-path e2e-passed)"

state() {
  printf '%s %s\n' "$(git rev-parse HEAD)" "$(git diff --no-ext-diff --no-color HEAD | git hash-object --stdin)"
}

case "${1:-}" in
  record)
    state >"$marker"
    ;;
  check)
    [ -f "$marker" ] && [ "$(cat "$marker")" = "$(state)" ]
    ;;
  *)
    echo "usage: $0 record|check" >&2
    exit 64
    ;;
esac
