import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The two identity roots, read once at plugin load. Machine-specific values live in an
 * untracked overlay, ~/.config/paseo/local.json, so this code can be versioned publicly:
 *   { "workRoot": "~/workspace/<name>", "personalRoot": "~/workspace/personal", "workGuidance": ["line", ...], "personalGuidance": ["line", ...] }
 * Without it the roots are ~/workspace/work and ~/workspace/personal and there is no extra guidance.
 * Copy kept identical in env-router and lead-flow (each plugin loads on its own).
 */
export const LOCAL_FILE = join(homedir(), ".config", "paseo", "local.json");

export type Local = {
  roots: { work: string; personal: string };
  workGuidance: string[];
  personalGuidance: string[];
  /** Set when local.json exists but cannot be read; callers surface it to the agent. */
  error?: string;
};

const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

export function loadLocal(file = LOCAL_FILE): Local {
  const local: Local = {
    roots: { work: join(homedir(), "workspace", "work"), personal: join(homedir(), "workspace", "personal") },
    workGuidance: [],
    personalGuidance: [],
  };
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return local; // no overlay: defaults
  }
  try {
    const cfg = JSON.parse(raw) as { workRoot?: unknown; personalRoot?: unknown; workGuidance?: unknown; personalGuidance?: unknown };
    if (typeof cfg.workRoot === "string" && cfg.workRoot) local.roots.work = expand(cfg.workRoot);
    if (typeof cfg.personalRoot === "string" && cfg.personalRoot) local.roots.personal = expand(cfg.personalRoot);
    if (Array.isArray(cfg.workGuidance)) local.workGuidance = cfg.workGuidance.filter((l) => typeof l === "string");
    if (Array.isArray(cfg.personalGuidance)) local.personalGuidance = cfg.personalGuidance.filter((l) => typeof l === "string");
  } catch (e) {
    local.error = `${file} is not valid JSON (${(e as Error).message.split("\n")[0]}), so the work root fell back to ${local.roots.work} and work and personal guidance are off`;
    console.error(`[paseo-local] ${local.error}`);
  }
  return local;
}
