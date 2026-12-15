import { expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { additions } from "./role";
import { readWorkGuidance } from "./work-guidance";

test("reads fresh work guidance, including an empty array, and falls back only when absent", () => {
  const work = mkdtempSync(join(tmpdir(), "work-guidance-"));
  const file = join(work, ".paseo", "guidance.json");
  const fallback = ["legacy line"];
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(readWorkGuidance(work, fallback)).toEqual(fallback);
    mkdirSync(join(work, ".paseo"));
    writeFileSync(file, '{"workGuidance":["new line"]}');
    expect(readWorkGuidance(work, fallback)).toEqual(["new line"]);
    writeFileSync(file, '{"workGuidance":[]}');
    expect(readWorkGuidance(work, fallback)).toEqual([]);
    writeFileSync(file, "private malformed content");
    expect(readWorkGuidance(work, fallback)).toEqual([expect.stringContaining("Tell the user")]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(file));
    expect(log.mock.calls.flat().join(" ")).not.toContain("private malformed content");

    log.mockClear();
    const linesFor = (root: "personal" | "work") => root === "work"
      ? readWorkGuidance(work, fallback)
      : ["personal line"];
    const personal = mkdtempSync(join(tmpdir(), "personal-"));
    const rules = additions({ cwd: personal, purpose: "interactive", agentId: "test",
      background: false }, "lead", { work, personal }, linesFor);
    expect(rules[0]).toContain("personal line");
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
    rmSync(work, { recursive: true, force: true });
  }
});
