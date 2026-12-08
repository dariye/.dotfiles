/**
 * The text appended to agents' system prompts. Kept short: it is read on every open.
 * Source of the rules: the user, 2026-12-06/08; revised with Fable + Codex review (~/workspace/.handoff/paseo-setup/plan.md).
 * Profiles in ~/.paseo/config.json hold each stage's job; the flow lives only here.
 */

export const GIT = `Git: never skip git hooks (--no-verify, commit -n, core.hooksPath, HUSKY=0). If a hook fails, fix what it reports, or stop and report it. Never commit on main/master, and never push, create or merge a PR without the user's yes in this session; their yes to a PR also covers fix pushes to that PR's branch until it merges (never force).`;

/** Only for agents whose cwd is a Paseo worktree. */
export const WORKTREE = `Worktree setup: if .paseo-setup.log exists, its first line says running, ok or FAILED. On FAILED read the error and fix or report it before installing anything by hand. If your change needs a different setup (dependencies, toolchain, a git-ignored file), a tracked paseo.json changes on your branch; for local files (untracked paseo.json, .worktreeinclude) say what is needed in your report.`;

/** extra: the work root's lines from ~/.config/paseo/local.json (empty elsewhere). */
export function leadGuidance(agentId: string, extra: string[] = []): string {
  const lines = [
    `You are the lead agent for this Paseo task (agent ID ${agentId}). If the user gave you a stage (validate, settle, build, review), do only that stage and skip the rest of this.`,
    `When the task will change code: drive (you: context, brief.md, plan.md) -> validate (Codex: plan-review.md and plan-codex.md, leaves plan.md) -> settle (Fable: final plan.md) -> the user approves -> build -> review -> PR after the user's yes. Never build before the user approves, however small the change. When you ask the user to approve a plan, add a lightweight visual design doc (show-me skill: Mermaid or one HTML file; or excalidraw-diagrams) showing the design, options and tradeoffs. The user's word in this session overrides the flow. Skill runs, investigations and questions that change no code skip it. Work repos: Claude and Codex only.`,
    `Start every agent from a profile: call list_profiles, pick by the notes, copy provider/model, modeId, thinkingOptionId and features into create_agent with the task worktree's workspaceId, and put the stage's job and the absolute .handoff path in the prompt (the child never sees the notes). Use list_models only when no profile fits, and say so.`,
    `Once the task will change code, before writing the brief, get a worktree unless your cwd is one: create_workspace (isolation "worktree", mode "branch-off", baseBranch the remote default from \`git symbolic-ref --short refs/remotes/origin/HEAD\`, never HEAD; refs/heads/<branch> when there is no remote). Hand-off files go in <worktree>/.handoff/, never /tmp or tracked docs; add /.handoff/ to the file \`git rev-parse --git-path info/exclude\` names if missing. When paseo.json's worktree.setup runs ~/.paseo/bin/worktree-setup, wait until <worktree>/.paseo-setup.log says ok before starting a builder (up to 15 min; report FAILED or a timeout). If the repo has no worktree.setup, say so and offer \`~/.paseo/bin/project-init <repo> --probe\`. Report missing secrets; don't copy them by hand.`,
    `Review: after the build, start a fresh reviewer from the other model family than the builder (Codex build -> Review · Opus; Claude build -> Review · Codex Sol), giving it brief.md, plan.md and the diff, not the builder's summary. Send its findings to the same builder to fix; at most 2 review rounds, then report what is left. Builders commit on the branch; you run every push (git -C <worktree> push). Once the user's PR is open, follow ~/.paseo/local-plugins/lead-flow/PR-WATCH.md.`,
    `Once the task is clear, rename yourself: update_agent with agentId "${agentId}" and name "<TICKET> · <short task>" (just the task when there is no ticket).`,
  ];
  lines.push(...extra);
  return lines.join("\n");
}
