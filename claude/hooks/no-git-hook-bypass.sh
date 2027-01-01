#!/bin/bash
# PreToolUse(Bash): refuse commands that skip git's pre-commit/pre-push checks.
# Paseo build agents run with bypassPermissions, so this denies rather than asks; a deny still applies there.
# Patterns are anchored on a real `git <subcommand>` (optionally after `-c k=v` / `-C dir`), so prose that
# merely mentions --no-verify or core.hooksPath (heredocs, docs) is not blocked. Reading core.hooksPath
# (no value after the key) is allowed; setting it is not.
# §5: agents never skip Git hooks.
cmd=$(jq -r '.tool_input.command // ""')
GIT='(^|[;&|(`[:space:]])git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*'
if printf '%s' "$cmd" | grep -qE \
  -e "${GIT}[[:space:]]+(commit|push|merge|rebase|am|cherry-pick|revert)[^|;&]*[[:space:]]--no-verify" \
  -e "${GIT}[[:space:]]+commit([[:space:]]+[^|;&]*)?[[:space:]]-[a-zA-Z]*n[a-zA-Z]*([[:space:]]|$)" \
  -e "(^|[;&|(\`[:space:]])git[[:space:]]+-c[[:space:]]+core\.hooksPath=" \
  -e "${GIT}[[:space:]]+config([[:space:]]+-[^[:space:]]+)*[[:space:]]+core\.hooksPath[[:space:]]+[^-[:space:];&|]" \
  -e '(^|[;&|(])[[:space:]]*((export|env)[[:space:]]+)?HUSKY=0([[:space:]]|;|$)'; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Skipping git hooks (--no-verify, -n, core.hooksPath, HUSKY=0) is not allowed. Fix what the hook reports, or stop and report it."}}'
fi
exit 0
