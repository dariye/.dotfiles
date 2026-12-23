import { existsSync, realpathSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { loadLocal } from "./roots";

/**
 * Each identity root holds a `.mcp.json` and CLAUDE.md that Claude Code loads by
 * walking up from its working directory (its skills do not load that way,
 * see skills.ts). A worktree outside the root loses both, so worktrees of a repo under a root
 * are created inside that root's `.worktrees/`.
 */
const local = loadLocal();
export const IDENTITY_ROOTS = [local.roots.work, local.roots.personal];
export const PERSONAL_ROOT = local.roots.personal;
/** Set when ~/.config/paseo/local.json exists but is unreadable (see roots.ts). */
export const LOCAL_ERROR = local.error;

function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** The identity root that contains `sourceCheckout`, or null when it sits outside all of them. */
export function rootFor(sourceCheckout: string, roots = IDENTITY_ROOTS): string | null {
  const source = real(sourceCheckout);
  for (const root of roots) {
    const r = real(root);
    if (source === r || source.startsWith(r + sep)) return r;
  }
  return null;
}

/**
 * Where the worktree should go: `<root>/.worktrees/<repo>-<slug>`, matching the worktrees
 * already kept there by hand. Returns null to keep Paseo's default (repo outside every root).
 */
export function placedPath(
  sourceCheckout: string,
  slug: string,
  roots = IDENTITY_ROOTS,
  exists: (p: string) => boolean = existsSync,
): string | null {
  const root = rootFor(sourceCheckout, roots);
  if (!root) return null;
  const base = join(root, ".worktrees", `${basename(real(sourceCheckout))}-${slug}`);
  let candidate = base;
  for (let n = 2; exists(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}
