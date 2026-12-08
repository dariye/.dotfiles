import type { PluginServerContext } from "@getpaseo/plugin/server";
import { miseAgentEnv } from "./server/mise-env";
import { LOCAL_ERROR, placedPath, rootFor } from "./server/placement";

// 1. Puts every Paseo worktree under the identity root (work or personal; see server/roots.ts) of its source
//    checkout, so agents there load that root's .mcp.json (Executor), CLAUDE.md and skills.
//    Repos outside both roots keep Paseo's default location.
// 2. Gives agents under a root the allowed mise variables (Cloudflare, toolchain PATH, npm config
//    path; see server/mise-env.ts), for this launch only (not saved), because agents do not run
//    mise's shell hook.
export default function contribute(server: PluginServerContext) {
  const offPlace = server.addHook("worktree.create.before", async ({ request }) => {
    const path = placedPath(request.sourceCheckout, request.slug);
    if (!path) return undefined;
    console.log(`[env-router] ${request.path} -> ${path}`);
    return { ...request, path };
  });

  const offEnv = server.addHook("agent.open.before", async ({ request }) => {
    if (!rootFor(request.cwd)) return undefined;
    const { env, error } = await miseAgentEnv(request.cwd);
    if (LOCAL_ERROR) {
      const note = `Environment: ${LOCAL_ERROR}. Tell the user.`;
      request = { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), note] };
    }
    if (error) {
      // Only on failure, so it costs no context normally.
      const note = `Environment: ${error} in ${request.cwd}, so injecting the mise variables (toolchain PATH, npm config, Cloudflare) failed for this session. Use this root's intended account and logins only; tell the user (fix: mise trust / mise env -C <dir>).`;
      return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), note] };
    }
    if (Object.keys(env).length === 0) return undefined;
    console.log(`[env-router] ${request.cwd}: added ${Object.keys(env).join(", ")}`);
    return { ...request, env: { ...request.env, ...env } };
  });

  return () => {
    offPlace();
    offEnv();
  };
}
