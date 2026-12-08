import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The two identity roots, read once at plugin load. Machine-specific values live in an
 * untracked overlay, ~/.config/paseo/local.json, so this code can be versioned publicly:
 *   { "workRoot": "~/workspace/<name>", "workGuidance": ["line", ...] }
 * Without it the work root is ~/workspace/work (the dotfiles default) and there is no work guidance.
 * Copy kept identical in env-router and lead-flow (each plugin loads on its own).
 */
export const LOCAL_FILE = join(homedir(), ".config", "paseo", "local.json");

export type Local = {
  roots: { work: string; personal: string };
  workGuidance: string[];
  /** Set when local.json exists but cannot be read; callers surface it to the agent. */
  error?: string;
};

const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

export function loadLocal(file = LOCAL_FILE): Local {
  const local: Local = {
    roots: { work: join(homedir(), "workspace", "work"), personal: join(homedir(), "workspace", "personal") },
    workGuidance: [],
  };
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return local; // no overlay: defaults
  }
  try {
    const cfg = JSON.parse(raw) as { workRoot?: unknown; workGuidance?: unknown };
    if (typeof cfg.workRoot === "string" && cfg.workRoot) local.roots.work = expand(cfg.workRoot);
    if (Array.isArray(cfg.workGuidance)) local.workGuidance = cfg.workGuidance.filter((l) => typeof l === "string");
  } catch (e) {
    local.error = `${file} is not valid JSON (${(e as Error).message.split("\n")[0]}), so the work root fell back to ${local.roots.work} and work guidance is off`;
    console.error(`[paseo-local] ${local.error}`);
  }
  return local;
}
