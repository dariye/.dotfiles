import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { loadLocal } from "./roots";

const overlay = (cfg: unknown) => {
  const file = join(mkdtempSync(join(tmpdir(), "roots-")), "local.json");
  writeFileSync(file, JSON.stringify(cfg));
  return file;
};

test("roots.ts is byte-identical in lead-flow and env-router", () => {
  expect(readFileSync(join(import.meta.dir, "roots.ts"), "utf8")).toBe(
    readFileSync(join(import.meta.dir, "../../env-router/server/roots.ts"), "utf8"),
  );
});

test("personalPaths and workPaths load as guidance mappings and leave the roots alone", () => {
  const before = loadLocal(overlay({}));
  const local = loadLocal(overlay({ personalPaths: ["~/workspace/dotfiles", "/abs/personal/"], workPaths: ["~/w"] }));
  expect(local.guidancePaths).toEqual({
    work: [join(homedir(), "w")],
    personal: [join(homedir(), "workspace/dotfiles"), "/abs/personal"],
  });
  expect(local.roots).toEqual(before.roots);
  expect(before.guidancePaths).toEqual({ work: [], personal: [] });
});

test("non-absolute entries are dropped and surfaced", () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const local = loadLocal(overlay({ personalPaths: ["relative/dir", 3, "/ok"] }));
    expect(local.guidancePaths.personal).toEqual(["/ok"]);
    expect(local.error).toContain("relative/dir");
  } finally {
    log.mockRestore();
  }
});
