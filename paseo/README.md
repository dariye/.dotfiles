# paseo

Config for [Paseo](https://paseo.sh) coding agents: two local plugins, three scripts and the agent profiles. `rcup` links them into `~/.paseo/`. The plugin folders are linked whole (`SYMLINK_DIRS` in `rcrc`), because Paseo's bundler refuses modules whose real path is outside the plugin folder.

| Path | What it does |
|---|---|
| `local-plugins/lead-flow/` | Adds the working rules to agents' system prompts: the git rule for every agent, the setup-log rule in worktrees, the plan -> build -> review -> PR flow for lead agents (plan review only when the change needs it; research goes to scouts). `PR-WATCH.md` is the PR loop. |
| `local-plugins/env-router/` | Puts worktrees under their identity root (work or personal), links the personal root's shared skills into new personal worktrees and injects an allowlist of mise variables into each agent. |
| `bin/worktree-setup` | Wraps a worktree setup command and writes `.paseo-setup.log` (`status: running / ok / FAILED`). |
| `bin/project-init` | Prepares a repo for Paseo worktrees: a local `paseo.json`, exclude lines, a Git pre-push wrapper, `.worktreeinclude` candidates and an optional `--probe`. |
| `bin/agent-pre-push` | Checks the Paseo role and protects main and master against accidental agent pushes. |
| `profiles.json` | The agent profiles (`daemon.agentProfiles`). Not linked. |

The research subagents live in `claude/agents/` and link into `~/.claude/agents/`. Leads use the Sonnet `scout` and Haiku `web-scout` for research. The [Claude push guard](../claude/hooks/guard-main-push.sh) checks reviews for automatic pushes and draft PRs. The [hook bypass guard](../claude/hooks/no-git-hook-bypass.sh) denies requests to skip hooks.

## Stage labels and review

Set `labels: {"flow.stage": "<stage>"}` when launching a stage from a profile. The supported stages are `validate`, `settle`, `build`, `review`, `second-reader` and `advisor`. Interactive agents get the matching stage rules even outside the configured roots. The plugin exports `PASEO_FLOW_ROLE` on agent opens. An unlabelled, foreground Claude agent with no parent is a `lead`. Other unlabelled agents are `worker`. `advise` is accepted as `advisor`; `drive` (the lead's own step) is a plain `worker`; any other stage label gets `unknown`. No label can make a lead. An agent whose label is invalid, or that another agent started without one, is told that its stage rules are missing; sessions nobody labels on purpose (the user's own, schedules, the CLI, probes, background helpers) are not.

The required reviewer appends each round to `<repo toplevel>/.handoff/review.md`. A clean round starts with these adjacent lines:

```text
Reviewed: <full 40-character HEAD sha>
Open: 0 blocker, 0 should-fix
```

The Claude hook checks the last round just before a lead runs `git -C <worktree> push origin <branch>` or `gh pr create --draft`. A missing, stale or open round prompts for approval. Gemini Neon is an optional second reader for personal repos and writes `review-gemini.md`.

## Gate for this directory

Run from the repo root: `python3 -m unittest discover -s tests -v` (it must list both hook suites; "Ran 0 tests" is a failure). Run from `paseo/local-plugins/lead-flow`: `bun install`, `bun test` and `bun run typecheck`. New worktrees run `bun install` there through `paseo.json`.

## Existing pre-push hooks

The native hook guards cooperating agents against mistakes. Deliberate bypass is outside its protection.

This repo tracks the wrapper in `.githooks/pre-push`, so Git runs it directly wherever `core.hooksPath=.githooks` and the checkout contains it. In a checkout under a configured root, `project-init` reports it as installed.

`project-init` installs the wrapper only in a vacant Git hook slot with `core.hooksPath` unset. If it leaves the slot alone, an existing shell hook can call the helper with this line while Git's full ref list is still available on stdin:

```sh
[ -z "${PASEO_AGENT_ID:-}" ] || { "$HOME/.paseo/bin/agent-pre-push" "$@" || exit 1; }
```

The helper consumes stdin for leads. If the existing hook also reads the ref list, preserve and replay it to both checks when integrating by hand. Unmarked shells keep their existing behavior.

## Machine-specific values

Nothing work-specific is in this repo. The plugins and `project-init` read an untracked overlay:

```json
// ~/.config/paseo/local.json
{
  "workRoot": "~/workspace/<work root>",
  "personalGuidance": ["extra lines for lead agents under ~/workspace/personal"]
}
```

Without the overlay, the roots default to `~/workspace/work` and `~/workspace/personal`. Store work-only lines in `<workRoot>/.paseo/guidance.json` as `{"workGuidance": ["extra line"]}`. Lead-flow reads it fresh on each interactive work-lead open. An absent file falls back to the overlay's legacy `workGuidance`. An empty array overrides it. On a malformed or unreadable file the lead is asked to report the path. This limits incidental reads. Filesystem access still permits reading the file.

## Set up

```sh
rcup                                   # links bin/ and the plugins
mkdir -p ~/.config/paseo && $EDITOR ~/.config/paseo/local.json
cp ~/.paseo/config.json ~/.paseo/config.json.bak \
  && jq --slurpfile p ~/workspace/dotfiles/paseo/profiles.json '.daemon.agentProfiles = $p[0]' \
    ~/.paseo/config.json.bak > ~/.paseo/config.json.new \
  && chmod 600 ~/.paseo/config.json.new \
  && mv ~/.paseo/config.json.new ~/.paseo/config.json \
  && paseo reload && paseo plugin reload env-router && paseo plugin reload lead-flow
```

To refresh `profiles.json` after changing profiles in Paseo: `jq '.daemon.agentProfiles' ~/.paseo/config.json > paseo/profiles.json`.
Claude profiles use family aliases; Codex, Gemini and the Claude models that run through Antigravity stay pinned and are bumped by hand when the setup review flags them.

## Chats

Open-ended chats have no project and live in `~/.paseo/workspaces/<id>`. The `new-chat` plugin from the user's `paseo-plugins` repo adds the Chat button, which starts `Elrond` from his profile (to start with `Celebrimbor` or `Fëanor` instead, use Paseo's `+`, choose no project first, then pick the profile). The host can call in partners (`@melkor`, `@galadriel @telchar`, or `@council` for everyone allowed) and hand off to a project lead when a chat turns into work.

Keep `~/.paseo/workspaces` as a real directory outside both configured roots: `lead-flow` resolves symlinks, so if `~/.paseo/workspaces` were a link to a folder inside a root, lead-flow would treat its chats as leads. The chat rules (`templates/chats/AGENTS.md`, linked below) cover every workspace without a project, so Claude started there with Paseo's own `+` acts as `Elrond`, other models may refuse, and, with `chatRoot` set as below, the `focus-sidebar` plugin's Leads list treats every project-free workspace as a chat, on both the Work and Personal side.

| Name | Job | Model |
|---|---|---|
| Elrond | Default host: keeps the thread, calls the others and hands off work | Claude Sonnet |
| Celebrimbor | Craft: shapes a loose idea into something well made (can also host) | Claude Opus |
| Fëanor | Hardest questions: one deep, original answer (can also host) | Claude Fable |
| Galadriel | Beauty and insight: what is missing, what it could become | Gemini Neon |
| Melkor | Counterpoint: attacks the idea, what is wrong and what to drop | Codex Sol |
| Telchar | Soundness: will it hold, and what is the simplest way to build it | Gemini Carbon |

```sh
mkdir -p ~/.paseo/workspaces
ln -s ~/workspace/dotfiles/templates/chats/AGENTS.md ~/.paseo/workspaces/AGENTS.md
ln -s AGENTS.md ~/.paseo/workspaces/CLAUDE.md
paseo plugin install <path to paseo-plugins>/plugins/new-chat
paseo plugin install <path to paseo-plugins>/plugins/ideas
# If you use the focus-sidebar plugin: in ~/.config/paseo/local.json, set "chatRoot": "~/.paseo/workspaces" for its Leads list, keeping the other keys.
```

The `ideas` plugin adds an Ideas row in the sidebar and gives chat hosts an `idea_save` tool, used only when the user asks to save an idea, tagged `work` or `personal`. Ideas live in `~/.paseo/plugin-data/ideas/ideas.json` (`$PASEO_HOME/plugin-data/ideas/ideas.json` when `PASEO_HOME` is set), a local file outside git because it holds work ideas too. Before the first write of a day, the plugin copies the file to `~/.paseo/plugin-data/ideas/backups/ideas-YYYY-MM-DD.json` (keeping the newest 30); those copies sit on the same disk and cover mistakes, not a lost disk. Paseo places new plugin rows last in the sidebar; move Ideas in Settings > Appearance.

To add or update only these six profiles without replacing local ones (dropping any older entry with the same `id`, plus `vishnu`, `brahma` and `shiva` if present, from a backup of `config.json`):

```sh
cp ~/.paseo/config.json ~/.paseo/config.json.bak \
  && jq --slurpfile p ~/workspace/dotfiles/paseo/profiles.json '
    ["elrond", "celebrimbor", "feanor", "galadriel", "melkor", "telchar"] as $ids
    | ($ids + ["vishnu", "brahma", "shiva"]) as $drop
    | .daemon.agentProfiles = (
        ((.daemon.agentProfiles // []) | map(select(.id | IN($drop[]) | not)))
        + ($p[0] | map(select(.id | IN($ids[]))))
      )
  ' ~/.paseo/config.json.bak > ~/.paseo/config.json.new \
  && chmod 600 ~/.paseo/config.json.new \
  && mv ~/.paseo/config.json.new ~/.paseo/config.json \
  && paseo reload
```

Changing a model is one edit in its profile. If the provider changes too, update its notes and the table above; the work-topic rule in the chat follows the provider by itself. Only the three on Claude can host: opened directly, the others ask you to start with a host.

## Schedules

Schedules live in Paseo's own state, not in this repo. Recreate them by hand after a reset:

```sh
# Weekly setup review: reads agents, token logs and "Lessons:" lines, writes ranked proposals
# to ~/.paseo/plugin-data/setup-review/. Propose-only; the user says "do proposal N" to build one.
paseo schedule create --name setup-review --cron "30 20 * * 1" --timezone Europe/Copenhagen \
  --provider claude/sonnet --thinking medium --mode auto \
  --cwd ~/workspace/personal --no-archive-on-finish \
  "Run the setup-review skill: read <path to setup-review>/SKILL.md and follow it exactly. Propose only; change no config or code, and start no other agents."
```

A run exits early with one line when fewer than five agents finished since the last one.
