import { execFile } from "node:child_process";
import { appendFile, lstat, mkdir, readFile, readdir, realpath, symlink } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

/**
 * Claude Code does not load skills from a folder above the git root, so a worktree of a nested repo
 * misses the ones in `<root>/.claude/skills`. This links them into the worktree. Only entries that are
 * themselves links count as shared: real folders there belong to the root's own repo.
 *
 * Never replaces anything the repo already has under that name. Each link is hidden through the repo's
 * `info/exclude` (shared by all its worktrees) before it is made, so it cannot end up in a commit.
 * Returns the names it linked.
 */
export async function linkRootSkills(worktree: string, root: string): Promise<string[]> {
  const shared = join(root, ".claude", "skills");
  const target = join(worktree, ".claude", "skills");
  const entries = await readdir(shared, { withFileTypes: true }).catch(() => []);
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isSymbolicLink()) continue;
    if (!(await realpath(join(shared, entry.name)).catch(() => null))) continue; // dangling
    if (await lstat(join(target, entry.name)).catch(() => null)) continue; // the repo's own wins
    names.push(entry.name);
  }
  if (names.length === 0) return [];

  // A repo may link .claude or its skills folder elsewhere; writing there would change files outside the worktree.
  const home = await realpath(worktree);
  for (const dir of [dirname(target), target]) {
    if (!(await lstat(dir).catch(() => null))) continue; // created below
    if (!(await realpath(dir).catch(() => "")).startsWith(home + sep)) return [];
  }
  await mkdir(target, { recursive: true });

  const { stdout } = await exec("git", ["-C", worktree, "rev-parse", "--path-format=absolute", "--git-path", "info/exclude"], { timeout: 5_000 });
  const exclude = stdout.trim();
  const current = await readFile(exclude, "utf8").catch(() => "");
  const known = new Set(current.split("\n").map((l) => l.trim().replace(/^\//, "")));
  const missing = names.map((n) => `.claude/skills/${n}`).filter((l) => !known.has(l));
  if (missing.length) {
    await mkdir(dirname(exclude), { recursive: true });
    await appendFile(exclude, `${current && !current.endsWith("\n") ? "\n" : ""}${missing.map((l) => `/${l}\n`).join("")}`);
  }
  for (const name of names) await symlink(join(shared, name), join(target, name));
  return names;
}
