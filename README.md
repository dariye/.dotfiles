# .dotfiles

![Screenshot](/screenshot.png?raw=true "Screenshot")

Laptop setup for my Apple Silicon Mac (M-series) running macOS Sonoma or later.

## Prerequisites

- Apple Silicon Mac (M1 or later)
- macOS Sonoma (14.0) or later
- Internet connection

### Getting started

```bash
# clone repository — this repo lives inside ~/workspace next to personal/
# and the work root (see "Workspace layout" below)
git clone git@github.com:dariye/.dotfiles.git ~/workspace/dotfiles
cd ~/workspace/dotfiles

# set your git identity
git config --global user.name "Your Name"
git config --global user.email "you@example.com"

# make setup script executable
chmod +x mac-setup

# see what a run would change (nothing is modified)
./mac-setup --check

# run setup script (links dotfiles via rcm, then installs runtimes)
./mac-setup

source ~/.config/fish/config.fish
```

`mac-setup` runs `rcup` itself, before `mise install` — the mise config has to be
linked into `~/.config` before mise can read it. It also bootstraps the work
root (`~/workspace/work` by default; seed files from `templates/workspace/`, local
metadata git repo) — the actual MOI widgets and beads memory arrive once you
pair Syncthing and share the `workspace-moi` folder.

Machine-local shell additions (installer-appended PATH lines, `GITHUB_TOKEN`
for mise, `WORKSPACE_WORK_ROOT` if the work root is not called `work/`) go in
`~/.config/fish/local.fish`, which `config.fish` sources if present and which
is never tracked here. Likewise, leak-check terms that would themselves
identify an employer go in `~/.config/leak-check/patterns`, not in this repo.

## Agent workflow

The agent setup in `claude/` and `paseo/` (the staged Paseo flow with cross-family review, the lead-flow plugin, scouts and git guards) is also published on its own, with a worked example and project templates, as [agent-workflow](https://github.com/dariye/agent-workflow). This repo stays the live source; agent-workflow is the curated copy.

## Workspace layout

`~/workspace` holds exactly three directories, so work and personal material
never share a git remote:

| Directory | What | Remote |
|---|---|---|
| `personal/` | Personal workspace repo: Claude skills, notes, personal projects (each its own repo, gitignored) | private GitHub repo |
| work root (`work/` by default, `WORKSPACE_WORK_ROOT` to rename) | Every work repo, plus the local-only metadata repo carrying `.moi-objects/` and `.beads-remotes/` | **none** — local-only, carried by Syncthing |
| `dotfiles/` | This repo | public |

Personal Claude skills live in `personal/skills/` and are **symlinked** into
`~/.claude/skills/` (never copied), so one edit updates every session. Work
conventions (global `CLAUDE.md`, rules, hooks) come from the team's knowledge
repo, not from here.


## The agent's brain

A setup for making the most out of agents: every store of project knowledge
has exactly one charter, so agents always know where to read and where to
write.

| Store | Charter | Lifetime | How it reaches a session |
|---|---|---|---|
| beads issues (per repo) | Units of work; spec issues carry full implementation detail | Until closed | Loaded by the claimant via `bd` |
| `bd remember` | ≤1-paragraph operational facts and gotchas | Until falsified | Pushed into every session via `bd prime` |
| `.claude/skills/` (per repo) | Procedures for a recurring task type (e.g. `moi-workspace`) | Life of the task type | Auto-loaded on task match |
| `CLAUDE.md` / `AGENTS.md` (per repo, stealth) | Harness ground rules for the repo | Until revised | Read at session start |
| `.moi-objects/` (in the work root) | The workspace UI itself — widgets, views, dashboards | Until rebuilt | Rendered by the moi server; carried by Syncthing |
| This dotfiles repo | Machine setup + carried harness config (`claude/settings.json`) | Until replaced | Linked by `rcup` |
| `~/.hermes` | Hermes' own scratch memory | Scratch | Hermes only — never canonical; beads is |

Two rules keep this honest: **beads is the single canonical memory** (every
other store is either config, procedure, or scratch), and **memory never
touches work git remotes** (beads syncs via `file://` Dolt remotes under
`.beads-remotes/` in the work root, carried by Syncthing).

## Leak guard

This repo is public and sits next to a work root, so two checks make sure
nothing employer-specific, secret-like or machine-specific lands in it:

- `scripts/leak-check` greps for work terms, secret shapes, home paths, email
  addresses and long digit runs. `.githooks/pre-commit` runs it on staged files
  (`mac-setup` sets `core.hooksPath`); CI runs it on the whole tree plus
  gitleaks over the full history. Genuinely public lines go in `.leak-allow`.
- The Claude settings seed above: the live file is never linked back here.
- Other repos reuse the scanner with their own `.leak-patterns` (one regex per
  line); the personal workspace repo does this for employer terms and bank
  account shapes.

## Doctor

`scripts/doctor` is a read-only health check for the whole setup: the three
roots, every rcm link, skill symlinks, moi registry paths and server, beads
`file://` remotes, the Syncthing folder path, and the leak-guard hooks. Run it
after moving anything; the personal yoga skill (monthly admin) runs it.

## Follow-ups

- Portable `gitconfig` (rebase on pull, rerere, default branch, aliases) with
  `[include] path = ~/.gitconfig.local` for identity and signing. Needs the
  identity moved into the local file before `rcup` can own `~/.gitconfig`.
- `scripts/backup <dest>`: ssh, gnupg and a curated `~/.claude` to an external
  path before a rebuild. Output holds secrets, so it must refuse any
  destination inside this repo.

## My programs
All of these are installed by `mac-setup`, via the Brewfile unless noted.

<details>
    <summary>Terminal</summary>
    <ul>
        <li><a href="https://ghostty.org/">Ghostty</a> with <a href="https://www.nordtheme.com/">Nord theme</a>.</li>
    </ul>
    <details>
        <summary>Shell</summary>
        <ul>
            <li><a href="https://fishshell.com/">Fish</a> with <a href="https://github.com/jorgebucaran/fisher">fisher pkg manager</a>.</li>
            <li><a href="https://starship.rs">Starship</a> with <a href="https://starship.rs/presets/pure-preset">Pure Preset</a>.</li>
            <li><a href="https://github.com/ajeetdsouza/zoxide">zoxide</a> — smarter cd (<code>z</code>/<code>zi</code>).</li>
            <li><a href="https://github.com/jesseduffield/lazygit">lazygit</a> — git TUI.</li>
        </ul>
    </details>
</details>

<details>
    <summary>Editors</summary>
    <ul>
        <li><a href="https://helix-editor.com/">Helix</a></li>
        <li><a href="https://zed.dev/">Zed</a></li>
    </ul>
    <details>
        <summary>Theme</summary>
        <ul>
            <li><a href="https://www.nordtheme.com/">nord</a></li>
        </ul>
    </details>
</details>

<details>
    <summary>Package managers</summary>
    <ul>
        <li><a href="https://homebrew.sh/">brew</a></li>
        <li><a href="https://mise.jdx.dev">mise</a></li>
    </ul>
</details>

<details>
    <summary>Dotfile manager</summary>
    <ul>
        <li><a href="http://thoughtbot.github.io/rcm/rcm.7.html">rcm</a></li>
    </ul>
</details>

<details>
    <summary>Productivity</summary>
    <ul>
        <li><a href="https://www.raycast.com">Raycast</a></li>
        <li><a href="https://rectangleapp.com/">Rectangle</a></li>
    </ul>
</details>

<details>
    <summary>AI</summary>
    <ul>
        <li><a href="https://ollama.com/">Ollama</a></li>
        <li><a href="https://github.com/gastownhall/beads">beads</a> — the memory layer for coding agents (<code>bd</code>), backed by an embedded <a href="https://www.dolthub.com/">Dolt</a> engine (the Brewfile's <code>dolt</code> CLI inspects and backs up the databases; <code>mac-setup</code> sets its commit identity). Per-repo: <code>bd init --stealth</code> + <code>bd setup claude --stealth</code> keep everything out of git via <code>.git/info/exclude</code>, so collaborators never see it. Cross-machine sync via <code>bd dolt push/pull</code> against <code>file://</code> Dolt remotes under <code>.beads-remotes/</code> in the work root (carried by Syncthing) — never against work git remotes. Telemetry is disabled globally via <code>config/bd/config.yaml</code>.</li>
        <li><a href="https://moi.computer/">moi</a> — local agent workspace UI, installed globally with bun by <code>mac-setup</code> (not on Homebrew). Runs as a launchd service on <code>localhost:13337</code>; run <code>moi init</code> inside each project repo. <code>config/fish/conf.d/bun.fish</code> puts <code>~/.bun/bin</code> on PATH for it.</li>
        <li>Claude Code — the portable baseline (theme, model, permissions, plugins, and two git guards from <code>claude/hooks/</code>: ask before main commits and pushes, deny skipped git hooks) lives in <code>claude/settings.json</code>. <code>mac-setup</code> <em>copies</em> it to <code>~/.claude/settings.json</code> only when that file is absent; only that file is excluded from rcup (skills under <code>claude/skills/</code> still link), so the live file can carry employer-specific config (auto-mode environment, work hooks, the global <code>CLAUDE.md</code>) that is never committed here and never overwritten. Personal skills come from the personal workspace repo (see "Workspace layout").</li>
        <li>Agent skills — installed by <code>mac-setup</code> via the <a href="https://www.skills.sh/">skills CLI</a> (see <code>AGENT_SKILLS</code> there; currently <code>show-me</code>), not vendored into this repo. Work-specific skills stay machine-local.</li>
        <li><a href="https://paseo.sh">Paseo</a> — coding-agent daemon. <code>paseo/</code> holds the local plugins, worktree scripts and agent profiles; work-specific values stay in an untracked <code>~/.config/paseo/local.json</code>. See <code>paseo/README.md</code>.</li>
        <li><a href="https://cursor.com/">Cursor</a> — via the Brewfile cask. Shares each repo's beads memory: <code>bd setup cursor --stealth</code> alongside the claude recipe. Not a moi harness.</li>
        <li><a href="https://github.com/NousResearch/hermes-agent">Hermes Agent</a> — installed by <code>mac-setup</code> (not on Homebrew). Provider-agnostic and a moi harness (<code>moi init --harness=hermes</code>). House rules: run <code>hermes setup</code> to pick a provider/model; no messaging gateways on a work machine; <code>~/.hermes</code> is scratch — beads stays the canonical memory.</li>
    </ul>
</details>
