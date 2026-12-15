import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { placedPath, rootFor } from "./placement";
import { loadLocal } from "./roots";

test("an alias in personalPaths changes neither placement nor environment eligibility", () => {
  const file = join(mkdtempSync(join(tmpdir(), "env-router-")), "local.json");
  writeFileSync(file, JSON.stringify({ personalPaths: ["/srv/dotfiles"], workPaths: ["/srv/other"] }));
  const local = loadLocal(file);
  const roots = [local.roots.work, local.roots.personal];
  expect(local.guidancePaths.personal).toEqual(["/srv/dotfiles"]);
  expect(rootFor("/srv/dotfiles", roots)).toBeNull();
  expect(placedPath("/srv/dotfiles", "slug", roots)).toBeNull();
  expect(rootFor("/srv/other", roots)).toBeNull();
});
