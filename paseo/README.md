# paseo

Config for [Paseo](https://paseo.sh) coding agents: two local plugins, two worktree scripts and the agent profiles. `rcup` links them into `~/.paseo/`. The plugin folders are linked whole (`SYMLINK_DIRS` in `rcrc`), because Paseo's bundler refuses modules whose real path is outside the plugin folder.

| Path | What it does |
|---|---|
| `local-plugins/lead-flow/` | Adds the working rules to agents' system prompts: the git rule for every agent, the setup-log rule in worktrees, the plan -> build -> review -> PR flow for lead agents (plan review only when the change needs it; research goes to scouts). `PR-WATCH.md` is the PR loop. |
| `local-plugins/env-router/` | Puts worktrees under their identity root (work or personal) and injects an allowlist of mise variables into each agent. |
| `bin/worktree-setup` | Wraps a worktree setup command and writes `.paseo-setup.log` (`status: running / ok / FAILED`). |
| `bin/project-init` | Prepares a repo for Paseo worktrees: a local `paseo.json`, exclude lines, `.worktreeinclude` candidates and an optional `--probe`. |
| `profiles.json` | The agent profiles (`daemon.agentProfiles`). Not linked. |

The research subagents the leads call live in `claude/agents/` (`scout` on Sonnet, `web-scout` on Haiku), linked into `~/.claude/agents/`. The git guards the agents rely on live in `claude/hooks/`: `guard-main-push.sh` asks before main commits and pushes (except a Paseo worktree branch's first push and `gh pr create --draft`, so leads can open draft PRs), and `no-git-hook-bypass.sh` denies skipped hooks.

## Machine-specific values

Nothing work-specific is in this repo. The plugins and `project-init` read an untracked overlay:

```json
// ~/.config/paseo/local.json
{
  "workRoot": "~/workspace/<work root>",
  "workGuidance": ["extra lines for lead agents in the work root"],
  "personalGuidance": ["extra lines for lead agents under ~/workspace/personal"]
}
```

Without it, the work root is `~/workspace/work` and there are no extra lines. If the file exists but is not valid JSON, agents are told so in their prompt.

## Set up

```sh
rcup                                   # links bin/ and the plugins
mkdir -p ~/.config/paseo && $EDITOR ~/.config/paseo/local.json
cp ~/.paseo/config.json ~/.paseo/config.json.bak
jq --slurpfile p ~/workspace/dotfiles/paseo/profiles.json '.daemon.agentProfiles = $p[0]' \
  ~/.paseo/config.json.bak > ~/.paseo/config.json
paseo reload && paseo plugin reload env-router && paseo plugin reload lead-flow
```

To refresh `profiles.json` after changing profiles in Paseo: `jq '.daemon.agentProfiles' ~/.paseo/config.json > paseo/profiles.json`.
