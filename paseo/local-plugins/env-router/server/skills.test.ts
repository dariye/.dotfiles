import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkRootSkills } from "./skills";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t", "-c", "core.hooksPath=/dev/null", "-C", cwd, ...args], { encoding: "utf8" });

/** A root with two shared skills, one own folder and one dangling link, plus a repo that has a worktree. */
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "env-router-skills-")));
  const shared = join(root, ".claude", "skills");
  mkdirSync(join(shared, "own"), { recursive: true });
  for (const name of ["alpha", "beta"]) {
    mkdirSync(join(root, "skills", name), { recursive: true });
    writeFileSync(join(root, "skills", name, "SKILL.md"), name);
    symlinkSync(`../../skills/${name}`, join(shared, name));
  }
  symlinkSync("../../skills/gone", join(shared, "gone"));
  const repo = join(root, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "commit", "-q", "--allow-empty", "-m", "init");
  const tree = join(root, ".worktrees", "repo-s");
  git(repo, "worktree", "add", "-q", "-b", "s", tree);
  return { root, repo, tree, exclude: join(repo, ".git", "info", "exclude") };
}

test("links shared skills, readable and hidden from git; skips own folders and dangling links", async () => {
  const { root, tree } = fixture();
  expect((await linkRootSkills(tree, root)).sort()).toEqual(["alpha", "beta"]);
  expect(readFileSync(join(tree, ".claude/skills/alpha/SKILL.md"), "utf8")).toBe("alpha");
  expect(readlinkSync(join(tree, ".claude/skills/beta"))).toBe(join(root, ".claude/skills/beta"));
  expect(() => lstatSync(join(tree, ".claude/skills/own"))).toThrow();
  expect(() => lstatSync(join(tree, ".claude/skills/gone"))).toThrow();
  expect(git(tree, "status", "--porcelain")).toBe("");
});

test("keeps the repo's own skill, adds no duplicate exclude lines and is safe to repeat", async () => {
  const { root, tree, exclude } = fixture();
  writeFileSync(exclude, ".claude/skills/beta"); // hidden by hand, no trailing newline
  mkdirSync(join(tree, ".claude/skills/alpha"), { recursive: true });
  writeFileSync(join(tree, ".claude/skills/alpha/SKILL.md"), "repo's own");
  expect(await linkRootSkills(tree, root)).toEqual(["beta"]);
  expect(await linkRootSkills(tree, root)).toEqual([]);
  expect(readFileSync(join(tree, ".claude/skills/alpha/SKILL.md"), "utf8")).toBe("repo's own");
  expect(readFileSync(exclude, "utf8")).toBe(".claude/skills/beta");
});

test("does not write through a skills folder that points outside the worktree", async () => {
  const { root, tree } = fixture();
  const outside = join(root, "outside");
  mkdirSync(outside);
  mkdirSync(join(tree, ".claude"));
  symlinkSync(outside, join(tree, ".claude/skills"));
  expect(await linkRootSkills(tree, root)).toEqual([]);
  expect(() => lstatSync(join(outside, "alpha"))).toThrow();

  const other = fixture();
  symlinkSync(outside, join(other.tree, ".claude"));
  expect(await linkRootSkills(other.tree, other.root)).toEqual([]);
  expect(() => lstatSync(join(outside, "skills"))).toThrow();
});

test("does nothing when the root shares no skills", async () => {
  const { tree } = fixture();
  const empty = realpathSync(mkdtempSync(join(tmpdir(), "env-router-empty-")));
  expect(await linkRootSkills(tree, empty)).toEqual([]);
});
