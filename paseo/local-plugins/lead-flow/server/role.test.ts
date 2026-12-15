import { describe, expect, test } from "bun:test";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { agentRequest, additions, roleOf, type Role } from "./role";
import { GIT, NAMING, PAGES, STAGES, WORKTREE, leadGuidance } from "./guidance";

const roots = { work: "/work", personal: "/personal" };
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
      expect(rules).toEqual([GIT, NAMING, PAGES, WORKTREE]);
    });
  }

  test("lead at the personal root configured with a trailing slash", () => {
    const [lead, ...rules] = additions(
      { ...request, cwd: "/personal" }, "lead", { ...roots, personal: "/personal/" },
      (root) => [`Guidance for ${root}`],
    );
    expect(lead).toContain("Guidance for personal");
    expect(rules).toEqual([GIT, NAMING, PAGES]);
  });

  test("stage rules travel outside the roots and to background agents", () => {
    expect(linesFor("/outside/example", "build")).toEqual([STAGES.build]);
    expect(linesFor("/personal/example", "build", true)).toEqual([GIT, NAMING, PAGES, STAGES.build]);
    expect(linesFor("/personal/example", "worker", true)).toEqual([]);
    expect(linesFor("/outside/example", "worker")).toEqual([]);
  });

  test("history opens preserve the existing environment and prompt", () => {
    const history: PluginSessionOpenRequest = {
      ...request, cwd: "/outside", purpose: "history", workspaceId: null,
      reason: "resume", title: null, metadata: {}, tools: [], mcpServers: {},
      env: { EXISTING: "keep" }, appendSystemPrompt: ["keep"],
    };
    expect(agentRequest(history, roots, () => [])).toEqual({
      ...history, env: { EXISTING: "keep", PASEO_FLOW_ROLE: "lead" },
    });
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
