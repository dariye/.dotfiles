import type { PluginServerContext } from "@getpaseo/plugin/server";
import { miseAgentEnv } from "./server/mise-env";
import { LOCAL_ERROR, PERSONAL_ROOT, placedPath, rootFor } from "./server/placement";
import { linkRootSkills } from "./server/skills";

// 1. Puts every Paseo worktree under the identity root (work or personal; see server/roots.ts) of its source
//    checkout, so agents there load that root's .mcp.json (Executor) and CLAUDE.md.
//    Repos outside both roots keep Paseo's default location.
// 2. Gives agents under a root the allowed mise variables (Cloudflare, toolchain PATH, npm config
//    path; see server/mise-env.ts), for this launch only (not saved), because agents do not run
//    mise's shell hook.
// 3. Links the personal root's shared skills into each new worktree under it (see server/skills.ts).
export default function contribute(server: PluginServerContext) {
  const offPlace = server.addHook("worktree.create.before", async ({ request }) => {
    const path = placedPath(request.sourceCheckout, request.slug);
    if (!path) return undefined;
    console.log(`[env-router] ${request.path} -> ${path}`);
    return { ...request, path };
  });

  const offSkills = server.addHook("worktree.create.after", async ({ worktree }) => {
    if (!rootFor(worktree.path, [PERSONAL_ROOT])) return;
    try {
      const names = await linkRootSkills(worktree.path, PERSONAL_ROOT);
      if (names.length) console.log(`[env-router] ${worktree.path}: linked skills ${names.join(", ")}`);
    } catch (error) {
      // A throw here would stop the worktree from being created; missing skills are not worth that.
      console.error(`[env-router] linking skills failed in ${worktree.path}: ${(error as Error).message.split("\n")[0]}`);
    }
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
    offSkills();
    offEnv();
  };
}
