# Lead flow

Lead-flow adds instructions for interactive agent opens. Launch agents from profiles with a `flow.stage` label of `validate`, `settle`, `build`, `review`, `second-reader` or `advisor`. Stage instructions apply across roots and for labelled background agents. Under the configured roots, agents also get Git, naming and handoff rules, plus setup instructions in worktrees.

The plugin sets `PASEO_FLOW_ROLE` on every open. A foreground, unlabelled Claude agent without a parent is a lead. Other unlabelled agents are workers. An invalid stage label sets `unknown`. The flow assigns pushes to leads. Where the wrapper is installed, `agent-pre-push` checks the role and protects main and master against mistakes by cooperating agents. Deliberate bypass is outside its protection. See the [Paseo README](../../README.md#existing-pre-push-hooks) for the line to add to an existing hook.

Leads write the brief and plan, validate when required, settle disputed blockers or high findings, and get the user's approval before build. The required reviewer writes each round to `<repo toplevel>/.handoff/review.md` starting with adjacent `Reviewed: <full 40-character HEAD sha>` and `Open: <n> blocker, <n> should-fix` lines. The Claude hook looks for a clean last round for HEAD on pushes and draft PR creation. Follow [PR-WATCH.md](PR-WATCH.md) after opening the draft. The optional Gemini reader writes `review-gemini.md`.

Both roots get the product, decision, design and RFC rules when those files exist in the repo. Personal extra lines come from `personalGuidance` in `~/.config/paseo/local.json`. Work leads read `<workRoot>/.paseo/guidance.json` at each interactive open and use the overlay's legacy `workGuidance` only if that file is absent.
