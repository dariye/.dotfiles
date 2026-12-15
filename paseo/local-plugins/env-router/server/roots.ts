import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The two identity roots, read once at plugin load. Machine-specific values live in an
 * untracked overlay, ~/.config/paseo/local.json, so this code can be versioned publicly:
 *   { "workRoot": "~/workspace/<name>", "personalRoot": "~/workspace/personal", "workGuidance": ["line", ...], "personalGuidance": ["line", ...],
 *     "workPaths": ["~/path/to/checkout", ...], "personalPaths": ["~/workspace/dotfiles", ...] }
 * Without it the roots are ~/workspace/work and ~/workspace/personal and there is no extra guidance.
 * workPaths and personalPaths map extra checkouts to a root for lead-flow's guidance only (the prompt text).
 * env-router ignores them: worktree placement and mise environments follow `roots` alone.
 * Copy kept identical in env-router and lead-flow (each plugin loads on its own).
 */
export const LOCAL_FILE = join(homedir(), ".config", "paseo", "local.json");

export type Local = {
  roots: { work: string; personal: string };
  workGuidance: string[];
  personalGuidance: string[];
  /** Extra checkouts (absolute, expanded) that get a root's guidance; never used for placement or environments. */
  guidancePaths: { work: string[]; personal: string[] };
  /** Set when local.json exists but cannot be read; callers surface it to the agent. */
  error?: string;
};

const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

export function loadLocal(file = LOCAL_FILE): Local {
  const local: Local = {
    roots: { work: join(homedir(), "workspace", "work"), personal: join(homedir(), "workspace", "personal") },
    workGuidance: [],
    personalGuidance: [],
    guidancePaths: { work: [], personal: [] },
  };
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return local; // no overlay: defaults
  }
  try {
    const cfg = JSON.parse(raw) as {
      workRoot?: unknown; personalRoot?: unknown; workGuidance?: unknown; personalGuidance?: unknown;
      workPaths?: unknown; personalPaths?: unknown;
    };
    if (typeof cfg.workRoot === "string" && cfg.workRoot) local.roots.work = expand(cfg.workRoot);
    if (typeof cfg.personalRoot === "string" && cfg.personalRoot) local.roots.personal = expand(cfg.personalRoot);
    if (Array.isArray(cfg.workGuidance)) local.workGuidance = cfg.workGuidance.filter((l) => typeof l === "string");
    if (Array.isArray(cfg.personalGuidance)) local.personalGuidance = cfg.personalGuidance.filter((l) => typeof l === "string");
    const dropped: string[] = [];
    for (const [key, root] of [["workPaths", "work"], ["personalPaths", "personal"]] as const) {
      if (!Array.isArray(cfg[key])) continue;
      for (const entry of cfg[key] as unknown[]) {
        const full = typeof entry === "string" ? expand(entry) : "";
        if (full.startsWith("/")) local.guidancePaths[root].push(full.replace(/\/+$/, "") || "/");
        else dropped.push(`${key}: ${JSON.stringify(entry)}`);
      }
    }
    if (dropped.length) {
      local.error = `${file} has paths that are not absolute or ~/ paths, so they were ignored (${dropped.join(", ")})`;
      console.error(`[paseo-local] ${local.error}`);
    }
  } catch (e) {
    local.error = `${file} is not valid JSON (${(e as Error).message.split("\n")[0]}), so the work root fell back to ${local.roots.work} and work and personal guidance are off`;
    console.error(`[paseo-local] ${local.error}`);
  }
  return local;
}
