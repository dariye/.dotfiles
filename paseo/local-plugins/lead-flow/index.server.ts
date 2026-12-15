import type { PluginServerContext } from "@getpaseo/plugin/server";
import { agentRequest, rootOf } from "./server/role";
import { loadLocal } from "./server/roots";
import { readWorkGuidance } from "./server/work-guidance";

const local = loadLocal();

export default function contribute(server: PluginServerContext) {
  return server.addHook("agent.open.before", async ({ request }) => {
    const result = agentRequest(request, local.roots, (root) => root === "work"
      ? readWorkGuidance(local.roots.work, local.workGuidance)
      : local.personalGuidance, { paths: local.guidancePaths });
    const role = result.env.PASEO_FLOW_ROLE;
    const root = rootOf(request.cwd, local.roots, { paths: local.guidancePaths }) ?? "outside roots";
    const unknown = role === "unknown" ? ` stage=${JSON.stringify(request.labels["flow.stage"])}` : "";
    console.log(`[lead-flow] ${request.agentId} (${role}, ${root})${unknown}`);
    return result;
  });
}
