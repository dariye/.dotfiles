import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const MISE = "/opt/homebrew/bin/mise";

/**
 * Only these variables travel from mise into agents: Cloudflare (per identity), the toolchain
 * (PATH with the repo's Node from .nvmrc, Java, Go, Rust) and the npm config path, so installs
 * use the root's registry config without a mise step in every command.
 * Not on this list: secrets. This list is not a barrier: whatever a root's mise.toml loads
 * also reaches the agent's shell through mise, so keep secrets out of mise files.
 */
const ALLOWED =
  /^(CLOUDFLARE_.*|PATH|NPM_CONFIG_USERCONFIG|JAVA_HOME|GOROOT|GOBIN|CARGO_HOME|RUSTUP_HOME|RUSTUP_TOOLCHAIN)$/;

/**
 * The allowed variables mise would set in `cwd` (e.g. the personal API token from the keychain).
 * Agents start from the Paseo daemon, not from a shell with mise's hook, so they would otherwise miss them.
 * On failure (untrusted file, missing keychain item) returns no env plus an error, which index.server.ts
 * turns into a one-line system-prompt note.
 */
export type MiseResult = { env: Record<string, string>; error?: string };

export async function miseAgentEnv(cwd: string): Promise<MiseResult> {
  try {
    const { stdout } = await exec(MISE, ["env", "--json", "-C", cwd], { timeout: 15_000 });
    const all = JSON.parse(stdout) as Record<string, string>;
    return { env: Object.fromEntries(Object.entries(all).filter(([k, v]) => ALLOWED.test(k) && v !== "")) };
  } catch (error) {
    const first = (error as Error).message.split("\n")[0];
    console.error(`[env-router] mise env failed in ${cwd}: ${first}`);
    return { env: {}, error: /untrusted|not trusted/i.test(first) ? "a mise config here is not trusted" : "mise env failed" };
  }
}
