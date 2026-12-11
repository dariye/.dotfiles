import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { GIT, NAMING, PAGES, STAGES, WORKTREE, leadGuidance } from "./guidance";

type RoleInput = Pick<PluginSessionOpenRequest, "provider" | "labels" | "background">;
export type Role = keyof typeof STAGES | "lead" | "worker" | "unknown";
type Root = "work" | "personal";
type Roots = Record<Root, string>;

export function roleOf({ provider, labels, background }: RoleInput): Role {
  if (Object.hasOwn(labels, "flow.stage")) {
    const stage = labels["flow.stage"];
    return Object.hasOwn(STAGES, stage) ? stage as keyof typeof STAGES : "unknown";
  }
  return provider.startsWith("claude") && !Object.hasOwn(labels, "paseo.parent-agent-id") && !background
    ? "lead"
    : "worker";
}

export function rootOf(cwd: string, roots: Roots): Root | undefined {
  return (["work", "personal"] as const).find((root) => {
    const base = roots[root].replace(/\/+$/, "");
    return cwd === base || cwd.startsWith(base + "/");
  });
}

export function additions(
  request: Pick<PluginSessionOpenRequest, "purpose" | "cwd" | "agentId" | "background">,
  role: Role,
  roots: Roots,
  extra: (root: Root) => string[],
): string[] {
  if (request.purpose !== "interactive") return [];
  const root = rootOf(request.cwd, roots);
  const added: string[] = [];
  if (root && (!request.background || role !== "worker")) {
    if (role === "lead") added.push(leadGuidance(request.agentId, extra(root)));
    added.push(GIT, NAMING, PAGES);
    if (request.cwd.includes("/.worktrees/")) added.push(WORKTREE);
  }
  if (role !== "lead" && role !== "worker" && role !== "unknown") added.push(STAGES[role]);
  return added;
}

export function agentRequest(
  request: PluginSessionOpenRequest,
  roots: Roots,
  extra: (root: Root) => string[],
): PluginSessionOpenRequest {
  const role = roleOf(request);
  const added = additions(request, role, roots, extra);
  return {
    ...request,
    env: { ...request.env, PASEO_FLOW_ROLE: role },
    ...(added.length ? { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ...added] } : {}),
  };
}
