import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { agentRequest, additions, roleOf, type Role } from "./role";
import { GIT, GIT_PERSONAL, NAMING, PAGES, STAGES, WORKTREE, leadGuidance } from "./guidance";

// The resolver canonicalizes the cwd, so the fixture directories must exist.
const base = realpathSync(mkdtempSync(join(tmpdir(), "role-")));
const roots = { work: join(base, "work"), personal: join(base, "personal") };
for (const dir of ["work/repo", "work/.worktrees/example", "personal/repo", "personal/example", "personal/.worktrees/example", "outside/example", "outside/repo"]) {
  mkdirSync(join(base, dir), { recursive: true });
}
const outside = join(base, "outside");
const input = { provider: "claude-code", labels: {}, background: false };

describe("roleOf", () => {
  for (const stage of ["validate", "settle", "build", "review", "second-reader", "advisor"] as const) {
    test(stage, () => {
      expect(roleOf({ ...input, labels: { "flow.stage": stage } })).toBe(stage);
    });
  }

  test("invalid and inherited keys", () => {
    expect(roleOf({ ...input, labels: { "flow.stage": "typo" } })).toBe("unknown");
    expect(roleOf({ ...input, labels: { "flow.stage": "toString" } })).toBe("unknown");
    expect(roleOf({ ...input, labels: Object.create({ "flow.stage": "build" }) })).toBe("lead");
  });

  test("only top-level foreground Claude agents are leads", () => {
    expect(roleOf(input)).toBe("lead");
    expect(roleOf({ ...input, labels: { "paseo.parent-agent-id": "parent" } })).toBe("worker");
    expect(roleOf({ ...input, background: true })).toBe("worker");
    expect(roleOf({ ...input, provider: "codex" })).toBe("worker");
  });
});

describe("additions", () => {
  const request = { ...input, agentId: "test", purpose: "interactive" } as const;
  const linesFor = (cwd: string, role: Role, background = false) =>
    additions({ ...request, cwd, background }, role, roots, (root) => [`Guidance for ${root}`]);

  for (const root of ["personal", "work"] as const) {
    test(`lead under ${root} root`, () => {
      const [lead, ...rules] = linesFor(`${roots[root]}/.worktrees/example`, "lead");
      expect(lead).toContain(`Guidance for ${root}`);
      expect(rules).toEqual([root === "personal" ? GIT_PERSONAL : GIT, NAMING, PAGES, WORKTREE]);
    });
  }

  test("lead at the personal root configured with a trailing slash", () => {
    const [lead, ...rules] = additions(
      { ...request, cwd: roots.personal }, "lead", { ...roots, personal: roots.personal + "/" },
      (root) => [`Guidance for ${root}`],
    );
    expect(lead).toContain("Guidance for personal");
    expect(rules).toEqual([GIT_PERSONAL, NAMING, PAGES]);
  });

  test("stage rules travel outside the roots and to background agents", () => {
    expect(linesFor(`${outside}/example`, "build")).toEqual([STAGES.build]);
    expect(linesFor(`${roots.personal}/example`, "build", true)).toEqual([GIT_PERSONAL, NAMING, PAGES, STAGES.build]);
    expect(linesFor(`${roots.personal}/example`, "worker", true)).toEqual([]);
    expect(linesFor(`${outside}/example`, "worker")).toEqual([]);
  });

  test("history opens preserve the existing environment and prompt", () => {
    const history: PluginSessionOpenRequest = {
      ...request, cwd: outside, purpose: "history", workspaceId: null,
      reason: "resume", title: null, metadata: {}, tools: [], mcpServers: {},
      env: { EXISTING: "keep" }, appendSystemPrompt: ["keep"],
    };
    expect(agentRequest(history, roots, () => [])).toEqual({
      ...history, env: { EXISTING: "keep", PASEO_FLOW_ROLE: "lead" },
    });
  });
});

describe("Git rule by root", () => {
  const request = { ...input, agentId: "test", purpose: "interactive", background: false } as const;
  const rulesFor = (cwd: string) =>
    additions({ ...request, cwd }, "lead", roots, () => []).filter((line) => line.startsWith("Git:"));
  // The pre-change text, pinned: the work root keeps it byte for byte.
  const WORK_GIT = "Git: never skip git hooks (--no-verify, commit -n, core.hooksPath, HUSKY=0). If a hook fails, fix what it reports, or stop and report it. Never commit on main/master. Only the lead pushes. Never push, create or merge a PR without the user's yes in this session; their yes to a PR also covers fix pushes to that PR's branch until it merges (never force). Exception, lead agents only: once the user approved the plan and the review has no open findings, push the task branch and open a draft PR without asking. Write the body to .handoff/pr-body.md and run gh pr create --draft --title \"...\" --body-file <worktree>/.handoff/pr-body.md as its own command with literal arguments; marking it ready, merging and anything on main stay the user's. Merge the base into a pushed branch. Never rewrite a pushed commit (rebase, amend, squash, reset, GitHub's rebase \"Update branch\"), never force-push, and never tell another agent to.";

  test("the work text is unchanged and only the personal root gets the exception", () => {
    expect(GIT).toBe(WORK_GIT);
    expect(rulesFor(`${roots.work}/repo`)).toEqual([WORK_GIT]);
    expect(rulesFor(`${roots.personal}/repo`)).toEqual([GIT_PERSONAL]);
    expect(GIT_PERSONAL).not.toBe(GIT);
  });

  test("an unresolved root gets no Git text at all", () => {
    expect(rulesFor(`${outside}/repo`)).toEqual([]);
  });

  test("the personal exception is conjunctive, scoped to the launch repository, the lead and the draft", () => {
    expect(GIT_PERSONAL).toContain(
      "Exception, lead agents only, for the task branch of the repository you were started in: " +
      "if the user approved this task's plan in this session and the last review of that branch's current HEAD has no open findings, " +
      "push that branch and open its draft PR without asking again.",
    );
    expect(GIT_PERSONAL).toContain("The build approval rule above is unchanged.");
    expect(GIT_PERSONAL).toContain("When you switch to another checkout, follow the policy of that destination repository; for an unknown destination ask.");
    expect(GIT_PERSONAL).toContain("never force, never main, never skip hooks; marking ready and merging stay the user's.");
    expect(GIT_PERSONAL).not.toContain("once the user approved the plan and the review has no open findings");
    // the rest of the rule is shared
    expect(GIT_PERSONAL.startsWith(WORK_GIT.slice(0, WORK_GIT.indexOf("Exception,")))).toBe(true);
    expect(GIT_PERSONAL.endsWith(WORK_GIT.slice(WORK_GIT.indexOf("Write the body to")))).toBe(true);
  });
});

describe("flow rules", () => {
  test("lead guidance lists valid stage names", () => {
    expect(leadGuidance("x")).toContain(Object.keys(STAGES).join(", "));
    expect(leadGuidance("x")).toContain("never drive or advise");
  });

  test("lead asks for plan links and keeps tiers and the family rule", () => {
    const lead = leadGuidance("x");
    expect(lead).toContain("file://");
    expect(lead).toContain("[plan.md](file:///abs/path/.handoff/plan.md)");
    expect(lead).toContain("Tiers: think with the strongest model for the job");
    expect(lead).toContain("Usage: list_profiles reports each provider's remaining usage.");
    expect(lead).toContain(
      "except on personal repos, where a Claude build is reviewed with Review · Gemini 4 Carbon instead of Review · Codex Sol",
    );
    expect(lead).toContain(
      "Review: use a fresh reviewer from the builder's other model family (Codex build -> Review · Opus; Claude build -> Review · Codex Sol). Family means the underlying model. Claude via Antigravity is still Claude.",
    );
  });

  test("worktree guidance explains sandboxed git", () => {
    expect(WORKTREE).toContain("outside the sandbox");
    expect(WORKTREE).toContain("as its own command");
    expect(WORKTREE).toContain("Only git leaves the sandbox");
  });

  test("pushed history is append-only", () => {
    expect(GIT).toContain("Never rewrite a pushed commit");
    expect(GIT).toContain("never tell another agent to");
  });

  test("findings left open record a discharge and still count", () => {
    const lead = leadGuidance("x");
    for (const guidance of [lead, STAGES.settle]) {
      expect(guidance).toContain("settles:");
      expect(guidance).toContain("lapses:");
    }
    expect(STAGES.review).toContain("Count all findings still open");
  });

  test("each stage hands back lessons in chat", () => {
    for (const guidance of Object.values(STAGES)) {
      expect(guidance).toContain('"Lessons:"');
      expect(guidance).toContain("not the hand-off file");
    }
    expect(leadGuidance("x")).toContain("Never put them in a public PR body");
  });
});
