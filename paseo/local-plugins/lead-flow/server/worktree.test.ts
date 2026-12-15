import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { additions, rootOf } from "./role";
import { GIT, WORKTREE } from "./guidance";
import { loadLocal } from "./roots";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wt-")));
const locked: string[] = [];
afterAll(() => {
  for (const dir of locked) chmodSync(dir, 0o755);
  rmSync(tmp, { recursive: true, force: true });
});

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
    const dir = join(roots.work, "r");
    mkdirSync(dir, { recursive: true });
    expect(rootOf(dir, roots)).toBe("work"); // control: the same existing directory, one identity
    expect(rootOf(dir, roots, { paths: { work: [], personal: [] } })).toBe("work");
    expect(rootOf(dir, roots, { paths: { work: [], personal: [roots.work] } })).toBeUndefined();
    expect(rootOf(dir, roots, { paths: { work: [], personal: [dir] } })).toBeUndefined();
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
      ["backlink ending in .git/", (f) => writeFileSync(join(f.admin, "gitdir"), `${join(f.top, ".git")}/\n`)],
      ["backlink naming a different symlink to the top marker", (f) => {
        symlinkSync(join(f.top, ".git"), join(f.top, "alias"));
        writeFileSync(join(f.admin, "gitdir"), `${join(f.top, "alias")}\n`);
      }],
      ["backlink naming a .git symlink in another directory", (f) => {
        const other = join(tmp, `other-${f.slug}`);
        mkdirSync(other);
        symlinkSync(join(f.top, ".git"), join(other, ".git"));
        writeFileSync(join(f.admin, "gitdir"), `${join(other, ".git")}\n`);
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

describe("canonical comparison and terminal conflicts", () => {
  test("a symlink inside a personal path that points at a work checkout is work", () => {
    mkdirSync(join(roots.personal, "dir"), { recursive: true });
    mkdirSync(join(roots.work, "repo"), { recursive: true });
    symlinkSync(join(roots.work, "repo"), join(roots.personal, "dir", "to-work"));
    expect(rootOf(join(roots.personal, "dir", "to-work"), roots, opts)).toBe("work");
    expect(rootOf(join(roots.personal, "dir", "to-work"), roots, { paths: { work: [], personal: [join(roots.personal, "dir")] } })).toBe("work");
  });

  test("a configured path reached through a symlink still matches the canonical cwd", () => {
    mkdirSync(join(tmp, "real-alias"), { recursive: true });
    symlinkSync(join(tmp, "real-alias"), join(tmp, "alias-link"));
    expect(rootOf(join(tmp, "real-alias"), roots, { paths: { work: [], personal: [join(tmp, "alias-link")] } })).toBe("personal");
  });

  test("an unreadable nested directory ends resolution instead of inheriting the parent's policy", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    const nested = join(top, "locked");
    mkdirSync(join(nested, ".git"), { recursive: true });
    chmodSync(nested, 0o600);
    locked.push(nested);
    expect(rootOf(nested, roots, opts)).toBeUndefined();
  });

  test("any cwd that cannot be canonicalized has no root", () => {
    const aliasDir = join(tmp, "alias-parent");
    mkdirSync(join(aliasDir, "locked"), { recursive: true });
    const mapped = { paths: { work: [], personal: [aliasDir] } };
    expect(rootOf(join(aliasDir, "ok"), roots, mapped)).toBeUndefined(); // missing leaf
    expect(rootOf(aliasDir, roots, mapped)).toBe("personal"); // control: the existing directory resolves
    expect(rootOf(join(aliasDir, "stale", "x"), roots, mapped)).toBeUndefined();
    expect(rootOf(`${aliasDir}/gone/../locked`, roots, mapped)).toBeUndefined(); // .. through a missing component
    symlinkSync(join(roots.work, "gone"), join(aliasDir, "dangling"));
    for (const spelling of [join(aliasDir, "dangling"), join(aliasDir, "dangling") + "/", join(aliasDir, "dangling", "x")]) {
      expect(rootOf(spelling, roots, mapped)).toBeUndefined();
    }
    writeFileSync(join(aliasDir, "file"), "x");
    expect(rootOf(join(aliasDir, "file", "child"), roots, mapped)).toBeUndefined();
    symlinkSync(join(aliasDir, "loop"), join(aliasDir, "loop"));
    expect(rootOf(join(aliasDir, "loop", "x"), roots, mapped)).toBeUndefined();
    const closed = join(aliasDir, "locked");
    chmodSync(closed, 0o600);
    locked.push(closed);
    expect(rootOf(join(closed, "x"), roots, mapped)).toBeUndefined();
    chmodSync(closed, 0o755);
    expect(rootOf(closed, roots, mapped)).toBe("personal"); // control: an existing dir still resolves
  });

  test("a stale container with an absent managed base never takes a direct mapping", () => {
    const absent = join(tmp, "absent", "worktrees");
    const everything = { paths: { work: [], personal: ["/"] }, managedBase: absent };
    for (const dir of [absent, join(absent, "id"), join(absent, "id", "slug")]) {
      expect(rootOf(dir, roots, everything)).toBeUndefined();
    }
  });

  test("the managed base and its <id> containers are never a root, even under a mapping", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    const everything = { paths: { work: [], personal: ["/"] }, managedBase: managed };
    const idDir = join(managed, "id");
    for (const dir of [managed, idDir]) {
      expect(rootOf(dir, roots, everything)).toBeUndefined();
      expect(rootOf(dir, roots, { paths: { work: [], personal: [dir] }, managedBase: managed })).toBeUndefined();
    }
    expect(rootOf(top, roots, everything)).toBe("personal");
  });

  test("the filesystem root is a valid identity root and part of conflict checks", () => {
    const all = { work: roots.work, personal: "/" };
    mkdirSync(join(tmp, "elsewhere2"), { recursive: true });
    expect(rootOf(join(tmp, "elsewhere2"), all)).toBe("personal");
    const existingWork = join(roots.work, "x");
    mkdirSync(existingWork, { recursive: true });
    expect(rootOf(existingWork, { ...roots, personal: "/tmp-unmatched" })).toBe("work"); // control: only work covers it
    expect(rootOf(existingWork, all)).toBeUndefined(); // "/" covers it too: conflict
    const file = join(tmp, "slash.json");
    writeFileSync(file, JSON.stringify({ workRoot: roots.work, personalRoot: roots.personal, personalPaths: ["/"] }));
    const local = loadLocal(file);
    expect(local.guidancePaths.personal).toEqual(["/"]);
    expect(local.error).toBeUndefined();
    expect(rootOf(join(tmp, "elsewhere2"), local.roots, { paths: local.guidancePaths })).toBe("personal");
    expect(rootOf(existingWork, local.roots, { paths: local.guidancePaths })).toBeUndefined();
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

  test("overlapping mappings give no rules, even for a valid personal source", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    const dir = join(tmp, "x", "r");
    mkdirSync(dir, { recursive: true });
    expect(linesFor(dir, { work: [join(tmp, "x")], personal: [] })[0]).toContain("Guidance for work"); // controls
    expect(linesFor(dir, { work: [], personal: [join(tmp, "x")] })[0]).toContain("Guidance for personal");
    expect(linesFor(dir, { work: [join(tmp, "x")], personal: [join(tmp, "x")] })).toEqual([]); // conflict at the cwd
    expect(linesFor(top, { work: [], personal: [managed] })[0]).toContain("Guidance for personal"); // control
    expect(linesFor(top, { work: [managed], personal: [managed] })).toEqual([]);
  });

  test("a managed worktree whose source matches both identities gets nothing", () => {
    const source = join(tmp, "contested", "repo");
    const { top } = fixture(source);
    expect(linesFor(top, { work: [], personal: [join(tmp, "contested")] })[0]).toContain("Guidance for personal"); // control
    expect(linesFor(top, { work: [join(tmp, "contested")], personal: [join(tmp, "contested")] })).toEqual([]);
    expect(rootOf(top, roots, { paths: { work: [source], personal: [source] }, managedBase: managed })).toBeUndefined();
  });

  test("a managed cwd whose own mapping disagrees with its source's identity gets nothing", () => {
    const { top } = fixture(join(roots.personal, "repo"));
    expect(linesFor(top, { work: [managed], personal: [] })).toEqual([]);
    expect(linesFor(top, { work: [], personal: [managed] })[0]).toContain("Guidance for personal");
  });

  test("a mapping over the managed tree never lends its identity to a nested checkout or marker", () => {
    const mapped = { work: [], personal: [managed] };
    const { top } = fixture(join(roots.personal, "repo"));
    mkdirSync(join(top, "vendor", ".git"), { recursive: true });
    expect(linesFor(join(top, "vendor"), mapped)).toEqual([]);
    mkdirSync(join(top, "tools"));
    writeFileSync(join(top, "tools", ".git"), "garbage");
    expect(linesFor(join(top, "tools"), mapped)).toEqual([]);
    const bad = join(managed, "id", "unresolved");
    mkdirSync(bad, { recursive: true });
    expect(linesFor(bad, mapped)).toEqual([]);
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
