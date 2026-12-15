import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { additions, rootOf } from "./role";
import { GIT, WORKTREE } from "./guidance";
import { loadLocal } from "./roots";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wt-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const managed = join(tmp, "paseo", "worktrees");
const roots = { work: join(tmp, "work"), personal: join(tmp, "personal") };
const alias = join(tmp, "elsewhere", "dotfiles");
const paths = { work: [] as string[], personal: [alias] };
const opts = { paths, managedBase: managed };
let n = 0;

/** A source checkout (a `.git` directory) and a managed worktree `<id>/<slug>` of it, with both pointers. */
function fixture(source: string) {
  const slug = `wt${n++}`;
  const top = join(managed, "id", slug);
  const admin = join(source, ".git", "worktrees", slug);
  mkdirSync(join(source, ".git", "worktrees"), { recursive: true });
  mkdirSync(admin, { recursive: true });
  mkdirSync(top, { recursive: true });
  writeFileSync(join(top, ".git"), `gitdir: ${admin}\n`);
  writeFileSync(join(admin, "gitdir"), `${join(top, ".git")}\n`);
  return { top, admin, slug };
}

describe("managed worktree resolution", () => {
  test("a worktree resolves to the root of its source", () => {
    expect(rootOf(fixture(join(roots.personal, "repo")).top, roots, opts)).toBe("personal");
    expect(rootOf(fixture(join(roots.work, "repo")).top, roots, opts)).toBe("work");
    expect(rootOf(fixture(alias).top, roots, opts)).toBe("personal");
    expect(rootOf(fixture(join(tmp, "unrelated")).top, roots, opts)).toBeUndefined();
  });

  test("an alias only counts for guidance when it is passed", () => {
    expect(rootOf(alias, roots, opts)).toBe("personal");
    expect(rootOf(alias, roots)).toBeUndefined();
    expect(rootOf(fixture(alias).top, roots, { managedBase: managed })).toBeUndefined();
  });

  test("a path matching both work and personal has no root", () => {
    expect(rootOf(join(roots.work, "r"), roots, { paths: { work: [], personal: [roots.work] } })).toBeUndefined();
  });

  test("a nested cwd resolves through the top level", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    const nested = join(top, "a", "b");
    mkdirSync(nested, { recursive: true });
    expect(rootOf(nested, roots, opts)).toBe("personal");
  });

  test("outside the managed base, or above a worktree, there is no root", () => {
    const source = join(roots.personal, "repo");
    const { top } = fixture(source);
    const copy = join(tmp, "copy");
    mkdirSync(copy);
    writeFileSync(join(copy, ".git"), readFileSync(join(top, ".git")));
    expect(rootOf(copy, roots, opts)).toBeUndefined();
    expect(rootOf(join(managed, "id"), roots, opts)).toBeUndefined();
    expect(rootOf(managed, roots, opts)).toBeUndefined();
  });

  test("traversal and symlink escapes give no root", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    expect(rootOf(join(top, "..", "..", ".."), roots, opts)).toBeUndefined();
    mkdirSync(join(tmp, "outside"), { recursive: true });
    symlinkSync(join(tmp, "outside"), join(top, "escape"));
    expect(rootOf(join(top, "escape"), roots, opts)).toBeUndefined();
    const link = join(managed, "id", "linked");
    symlinkSync(join(tmp, "outside"), link);
    expect(rootOf(link, roots, opts)).toBeUndefined();
  });

  describe("bad pointers and backlinks", () => {
    const source = join(roots.personal, "repo");
    const cases: [string, (f: ReturnType<typeof fixture>) => void][] = [
      ["malformed pointer", (f) => writeFileSync(join(f.top, ".git"), "nonsense")],
      ["relative pointer", (f) => writeFileSync(join(f.top, ".git"), `gitdir: .git/worktrees/${f.slug}\n`)],
      ["extra line", (f) => writeFileSync(join(f.top, ".git"), `gitdir: ${f.admin}\nmore\n`)],
      ["oversized pointer", (f) => writeFileSync(join(f.top, ".git"), `gitdir: ${f.admin}\n` + "x".repeat(5000))],
      ["symlinked pointer", (f) => {
        const real = join(tmp, `real-${f.slug}`);
        writeFileSync(real, `gitdir: ${f.admin}\n`);
        rmSync(join(f.top, ".git"));
        symlinkSync(real, join(f.top, ".git"));
      }],
      ["fifo pointer", (f) => {
        rmSync(join(f.top, ".git"));
        spawnSync("mkfifo", [join(f.top, ".git")]);
      }],
      ["pointer outside .git/worktrees", (f) => writeFileSync(join(f.top, ".git"), `gitdir: ${join(source, ".git")}\n`)],
      ["malformed backlink", (f) => writeFileSync(join(f.admin, "gitdir"), "nonsense")],
      ["oversized backlink", (f) => writeFileSync(join(f.admin, "gitdir"), join(f.top, ".git") + "\n" + "x".repeat(5000))],
      ["trailing data in backlink", (f) => writeFileSync(join(f.admin, "gitdir"), join(f.top, ".git") + "\nmore\n")],
      ["symlinked backlink", (f) => {
        const real = join(tmp, `back-${f.slug}`);
        writeFileSync(real, `${join(f.top, ".git")}\n`);
        rmSync(join(f.admin, "gitdir"));
        symlinkSync(real, join(f.admin, "gitdir"));
      }],
      ["fifo backlink", (f) => {
        rmSync(join(f.admin, "gitdir"));
        spawnSync("mkfifo", [join(f.admin, "gitdir")]);
      }],
      ["backlink naming another worktree", (f) => {
        const other = fixture(source);
        writeFileSync(join(f.admin, "gitdir"), `${join(other.top, ".git")}\n`);
      }],
      ["missing backlink", (f) => rmSync(join(f.admin, "gitdir"))],
      ["admin dir not inside a .git directory", (f) => {
        // the admin entry exists and the backlink matches, but its `.git` parent is a symlink to a file
        const odd = join(tmp, `odd-${f.slug}`);
        mkdirSync(join(odd, "worktrees"), { recursive: true });
        mkdirSync(join(odd, "worktrees", f.slug));
        writeFileSync(join(odd, "worktrees", f.slug, "gitdir"), `${join(f.top, ".git")}\n`);
        writeFileSync(join(f.top, ".git"), `gitdir: ${join(odd, "worktrees", f.slug)}\n`);
      }],
    ];
    for (const [name, mutate] of cases) {
      test(name, () => {
        const f = fixture(source);
        expect(rootOf(f.top, roots, opts)).toBe("personal");
        mutate(f);
        expect(rootOf(f.top, roots, opts)).toBeUndefined();
      });
    }
  });

  test("a nested independent checkout or invalid marker inherits nothing", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    const nestedRepo = join(top, "vendor", "other");
    mkdirSync(join(nestedRepo, ".git"), { recursive: true });
    expect(rootOf(nestedRepo, roots, opts)).toBeUndefined();
    expect(rootOf(join(nestedRepo, "src"), roots, opts)).toBeUndefined();
    const nestedBad = join(top, "tools");
    mkdirSync(nestedBad);
    writeFileSync(join(nestedBad, ".git"), "garbage");
    expect(rootOf(nestedBad, roots, opts)).toBeUndefined();
    expect(rootOf(top, roots, opts)).toBe("personal");
  });
});

describe("prompt for managed worktrees", () => {
  const request = { agentId: "t", purpose: "interactive", background: false } as const;
  const linesFor = (cwd: string, local = paths) =>
    additions({ ...request, cwd }, "lead", roots, (root) => [`Guidance for ${root}`], { paths: local, managedBase: managed });

  test("a worktree of a personal repo gets the personal rules and WORKTREE", () => {
    const [lead, ...rules] = linesFor(fixture(join(roots.personal, "repo")).top);
    expect(lead).toContain("Guidance for personal");
    expect(rules).toHaveLength(4);
    expect(rules).toContain(WORKTREE);
  });

  test("a worktree of a work repo gets work guidance, not personal", () => {
    const [lead, ...rules] = linesFor(fixture(join(roots.work, "repo")).top);
    expect(lead).toContain("Guidance for work");
    expect(lead).not.toContain("Guidance for personal");
    expect(rules).toContain(GIT);
  });

  test("an unresolved worktree gets nothing", () => {
    expect(linesFor(fixture(join(tmp, "unrelated")).top)).toEqual([]);
  });

  test("a nested checkout under a personal worktree gets no personal rules", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    mkdirSync(join(top, "x", ".git"), { recursive: true });
    expect(linesFor(join(top, "x"))).toEqual([]);
  });

  test("an alias loaded through loadLocal yields the personal prompt", () => {
    const file = join(tmp, "local.json");
    writeFileSync(file, JSON.stringify({ workRoot: roots.work, personalRoot: roots.personal, personalPaths: [alias] }));
    const local = loadLocal(file);
    const [lead] = linesFor(alias, local.guidancePaths);
    expect(lead).toContain("Guidance for personal");
    expect(linesFor(fixture(alias).top, local.guidancePaths)[0]).toContain("Guidance for personal");
  });
});
