import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The plugin reads ~/.config/paseo/local.json when it loads and Bun fixes HOME at startup, so the real
// entry point runs in a child process whose HOME holds a fixture overlay. The child registers the plugin
// against a fake server and drives the placement and agent-open hooks.
const driver = (entry: string, work: string, personal: string, alias: string) => `
  const { default: contribute } = await import(${JSON.stringify(entry)});
  const hooks = new Map();
  contribute({ addHook: (name, fn) => (hooks.set(name, fn), () => {}) });
  const place = (sourceCheckout) => hooks.get("worktree.create.before")({ request: { sourceCheckout, slug: "s", path: "/default" } });
  const open = (cwd) => hooks.get("agent.open.before")({ request: { cwd, env: {}, appendSystemPrompt: [] } });
  console.log(JSON.stringify({
    control: await place(${JSON.stringify(join(personal, "repo"))}),
    aliasPlacement: await place(${JSON.stringify(alias)}),
    otherPlacement: await place("/srv/other"),
    aliasEnv: (await open(${JSON.stringify(alias)})) ?? null,
    otherEnv: (await open("/srv/other")) ?? null,
  }));
`;

test("guidance paths change neither default placement nor environment injection", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "env-router-")));
  const work = join(home, "work");
  const personal = join(home, "personal");
  const alias = join(home, "elsewhere", "dotfiles");
  for (const dir of [work, personal, alias]) mkdirSync(dir, { recursive: true });
  mkdirSync(join(home, ".config", "paseo"), { recursive: true });
  writeFileSync(
    join(home, ".config", "paseo", "local.json"),
    JSON.stringify({ workRoot: work, personalRoot: personal, personalPaths: [alias], workPaths: ["/srv/other"] }),
  );
  const run = spawnSync(process.execPath, ["-e", driver(join(import.meta.dir, "..", "index.server"), work, personal, alias)], {
    env: { ...process.env, HOME: home }, encoding: "utf8",
  });
  expect(run.status).toBe(0);
  const out = JSON.parse(run.stdout.trim().split("\n").pop()!);
  // Control: a source under a real root is still placed in that root.
  expect(out.control.path).toBe(join(personal, ".worktrees", "repo-s"));
  // Aliases keep Paseo's default location and get no environment.
  expect(out.aliasPlacement ?? null).toBeNull();
  expect(out.otherPlacement ?? null).toBeNull();
  expect(out.aliasEnv).toBeNull();
  expect(out.otherEnv).toBeNull();
});
