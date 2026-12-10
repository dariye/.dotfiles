import type { PluginServerContext } from "@getpaseo/plugin/server";
import { GIT, NAMING, PAGES, WORKTREE, leadGuidance } from "./server/guidance";
import { loadLocal } from "./server/roots";

const local = loadLocal();
const ROOTS = { work: local.roots.work + "/", personal: local.roots.personal + "/" } as const;

function rootOf(cwd: string): keyof typeof ROOTS | null {
  for (const [name, prefix] of Object.entries(ROOTS)) {
    if (cwd === prefix.slice(0, -1) || cwd.startsWith(prefix)) return name as keyof typeof ROOTS;
  }
  return null;
}

// Appends the user's rules to agents' system prompts for this open only (not saved on the agent).
// A lead is a Claude agent without the parent label Paseo sets on agents another agent created
// (Codex never drives). Worktree text only for agents whose cwd is a Paseo worktree.
export default function contribute(server: PluginServerContext) {
  return server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose !== "interactive" || request.background) return undefined;
    const root = rootOf(request.cwd);
    if (!root) return undefined;
    const isLead = request.provider.startsWith("claude") && !request.labels["paseo.parent-agent-id"];
    const added = [GIT, NAMING, PAGES];
    if (request.cwd.includes("/.worktrees/")) added.push(WORKTREE);
    if (isLead) added.unshift(leadGuidance(request.agentId, root === "work" ? local.workGuidance : local.personalGuidance));
    console.log(`[lead-flow] ${request.agentId} (${isLead ? "lead" : "child"}, ${root})`);
    return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ...added] };
  });
}
