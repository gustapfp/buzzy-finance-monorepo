#!/bin/sh
# PreToolUse hook: refuses to open a pull request unless `pnpm test:e2e` passed on the
# code as it is now (see scripts/e2e-gate.sh). Covers `gh pr create` in Bash and the
# GitHub MCP tool that creates a pull request.
set -eu

input="$(cat)"
tool="$(printf '%s' "$input" | jq -r '.tool_name // ""')"

case "$tool" in
  Bash)
    # Only where gh is the command run: at the start of a line or after ; & | ( or $(.
    printf '%s' "$input" | jq -r '.tool_input.command // ""' |
      grep -Eq '(^|[;&|(])[[:space:]]*(command[[:space:]]+)?gh[[:space:]]+pr[[:space:]]+create' || exit 0
    ;;
  mcp__github__create_pull_request) ;;
  *) exit 0 ;;
esac

# Each worktree records its own E2E run, so check the one the command runs in. Outside this
# repository, check the project folder.
common_dir() { git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null; }
project="${CLAUDE_PROJECT_DIR:-.}"
cwd="$(printf '%s' "$input" | jq -r '.cwd // ""')"
if [ -n "$cwd" ] && [ "$(common_dir "$cwd")" = "$(common_dir "$project")" ]; then
  project="$(git -C "$cwd" rev-parse --show-toplevel)"
fi

cd "$project"
if sh scripts/e2e-gate.sh check; then
  exit 0
fi

jq -n '{
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: "Run `pnpm test:e2e` from the repo root first. A pull request opens only after the E2E suite passed on the current commit with no uncommitted changes since the run."
  }
}'
