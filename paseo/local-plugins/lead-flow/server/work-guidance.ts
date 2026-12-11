import { readFileSync } from "node:fs";
import { join } from "node:path";

export function readWorkGuidance(workRoot: string, fallback: string[]): string[] {
  const file = join(workRoot, ".paseo", "guidance.json");
  try {
    const config = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(config?.workGuidance) && config.workGuidance.every((line: unknown) => typeof line === "string")) {
      return config.workGuidance;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
  }
  console.error(`[lead-flow] Cannot read valid work guidance from ${file}`);
  return [`Work guidance could not be loaded from ${file}. Tell the user.`];
}
