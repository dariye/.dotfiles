import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { GIT, GIT_PERSONAL, NAMING, PAGES, STAGES, WORKTREE, leadGuidance } from "./guidance";

type RoleInput = Pick<PluginSessionOpenRequest, "provider" | "labels" | "background">;
export type Role = keyof typeof STAGES | "lead" | "worker" | "unknown";
type Root = "work" | "personal";
type Roots = Record<Root, string>;

/** Step words leads have used as labels. `advise` is the advisor stage. */
const ALIASES: Record<string, keyof typeof STAGES> = { advise: "advisor" };
/** `drive` is the lead's own step, not a stage a child can hold: a plain, non-privileged worker. */

export function roleOf({ provider, labels, background }: RoleInput): Role {
  if (Object.hasOwn(labels, "flow.stage")) {
    // Whatever the label says, it never grants lead: only the unlabelled rule below can.
    const stage = labels["flow.stage"];
    if (Object.hasOwn(STAGES, stage)) return stage as keyof typeof STAGES;
    if (Object.hasOwn(ALIASES, stage)) return ALIASES[stage];
    return stage === "drive" ? "worker" : "unknown";
  }
  return provider.startsWith("claude") && !Object.hasOwn(labels, "paseo.parent-agent-id") && !background
    ? "lead"
    : "worker";
}

export type GuidancePaths = { work: string[]; personal: string[] };
export type ResolveOptions = {
  /** Extra checkouts mapped to a root for guidance only (local.json personalPaths / workPaths). */
  paths?: GuidancePaths;
  /** Where Paseo keeps managed worktrees; ~/.paseo/worktrees unless a test says otherwise. */
  managedBase?: string;
};

const MANAGED_BASE = join(homedir(), ".paseo", "worktrees");
const MAX_POINTER = 4096;

const real = (path: string): string | undefined => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const under = (path: string, base: string) =>
  base === "/" ? path.startsWith("/") : path === base || path.startsWith(base + "/");

/** An absolute path without trailing slashes; the filesystem root stays "/". */
const normalize = (path: string) => path.replace(/\/+$/, "") || "/";

/**
 * Which identity a canonical path belongs to. Both sides are canonical: a configured base that exists
 * is compared by realpath (a base that does not exist cannot contain a real path). A path under
 * both identities is a conflict, which callers treat as no root and never as either identity.
 */
function classify(path: string, roots: Roots, paths?: GuidancePaths): Root | "conflict" | undefined {
  const inside = (bases: string[]) => bases.some((raw) => {
    if (!raw) return false;
    const base = normalize(raw);
    return under(path, real(base) ?? base);
  });
  const work = inside([roots.work, ...(paths?.work ?? [])]);
  const personal = inside([roots.personal, ...(paths?.personal ?? [])]);
  return work && personal ? "conflict" : work ? "work" : personal ? "personal" : undefined;
}

/** One bounded read of a small regular file: no symlink at the end, no blocking on a FIFO, nothing past 4 KiB. */
function readPointer(file: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return undefined;
    const buffer = Buffer.alloc(MAX_POINTER + 1);
    let length = 0;
    for (;;) {
      const n = readSync(fd, buffer, length, buffer.length - length, null);
      if (n === 0) break;
      length += n;
      if (length > MAX_POINTER) return undefined;
    }
    return buffer.toString("utf8", 0, length);
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Exactly one line holding an absolute path (after `prefix`), with at most a final newline. */
function oneLine(text: string | undefined, prefix: string): string | undefined {
  const match = text === undefined ? null : new RegExp(`^${prefix}(/[^\\r\\n]*)\\n?$`).exec(text);
  return match?.[1];
}

/**
 * The source checkout of a Paseo-managed worktree, or undefined. `cwd` must canonically sit in
 * <managedBase>/<id>/<slug>/...; the nearest `.git` entry of any type going up must be a regular file
 * at <id>/<slug> that points at <source>/.git/worktrees/<entry>, whose own gitdir names that file back.
 */
export function sourceOf(cwd: string, managedBase = MANAGED_BASE): string | undefined {
  const canonical = real(cwd);
  const base = real(managedBase);
  if (!canonical || !base || !canonical.startsWith(base + "/")) return undefined;
  const [id, slug] = canonical.slice(base.length + 1).split("/");
  if (!id || !slug) return undefined;
  const top = join(base, id, slug);
  for (let dir = canonical; ; dir = dirname(dir)) {
    const marker = markerState(join(dir, ".git"));
    if (marker === "unknown") return undefined; // cannot tell: no root, never the parent's
    if (marker === "present") {
      if (dir !== top) return undefined; // a nested checkout or marker: inherit nothing
      break;
    }
    if (dir === top) return undefined;
  }
  const admin = oneLine(readPointer(join(top, ".git")), "gitdir: ");
  const entry = admin && real(admin);
  if (!entry || basename(dirname(entry)) !== "worktrees") return undefined;
  const gitDir = dirname(dirname(entry));
  if (basename(gitDir) !== ".git" || !isDirectory(gitDir)) return undefined;
  const back = oneLine(readPointer(join(entry, "gitdir")), "");
  // The recorded path itself must name <top>/.git: its parent canonical, its last component literally ".git".
  if (!back || back.endsWith("/") || basename(back) !== ".git" || real(dirname(back)) !== top) return undefined;
  return dirname(gitDir);
}

function markerState(path: string): "present" | "absent" | "unknown" {
  try {
    lstatSync(path);
    return "present";
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR" ? "absent" : "unknown";
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The root for guidance, and whether it came through a managed worktree.
 * A canonical cwd under the managed base is decided by the resolver alone (a direct mapping never wins
 * there), and must agree with any mapping covering its own location. A conflict is terminal.
 */
function resolve(cwd: string, roots: Roots, options: ResolveOptions): { root?: Root; managed: boolean } {
  // Strict: any lookup failure leaves the identity unestablished. A ".." segment is refused outright,
  // because a runtime may normalize it lexically and skip a missing component it passes through.
  const canonical = cwd.startsWith("/") && !cwd.split("/").includes("..") ? real(cwd) : undefined;
  if (!canonical) return { managed: false };
  const literal = normalize(options.managedBase ?? MANAGED_BASE);
  const base = real(literal) ?? literal;
  if (under(canonical, base) || under(canonical, literal)) { // the base and its <id> containers too: sourceOf refuses them
    const source = sourceOf(canonical, base);
    if (!source) return { managed: false };
    const origin = classify(source, roots, options.paths);
    const location = classify(canonical, roots, options.paths);
    if (origin === undefined || origin === "conflict" || location === "conflict") return { managed: false };
    if (location !== undefined && location !== origin) return { managed: false };
    return { root: origin, managed: true };
  }
  const direct = classify(canonical, roots, options.paths);
  return direct === undefined || direct === "conflict" ? { managed: false } : { root: direct, managed: false };
}

export function rootOf(cwd: string, roots: Roots, options: ResolveOptions = {}): Root | undefined {
  return resolve(cwd, roots, options).root;
}

/**
 * A line when stage-specific rules are missing for an agent that should have them: an invalid label, `drive`,
 * or no label at all on an agent another agent started. Sessions nobody labels on purpose (the user's own,
 * schedules, the CLI, probes, background helpers) get nothing.
 */
function stageWarning(labels: Record<string, string>, background: boolean): string | undefined {
  const valid = Object.keys(STAGES).join(", ");
  const tail = `If you were given a stage, tell whoever started you; the Git, naming and pages rules still apply.`;
  if (Object.hasOwn(labels, "flow.stage")) {
    const stage = labels["flow.stage"];
    if (Object.hasOwn(STAGES, stage) || Object.hasOwn(ALIASES, stage)) return undefined;
    return `Stage rules are missing: your flow.stage label ${JSON.stringify(stage.slice(0, 40))} is not a stage (valid: ${valid}). ${tail}`;
  }
  if (!background && Object.hasOwn(labels, "paseo.parent-agent-id")) {
    return `Stage rules are missing: another agent started you without a flow.stage label (valid: ${valid}). ${tail}`;
  }
  return undefined;
}

export function additions(
  request: Pick<PluginSessionOpenRequest, "purpose" | "cwd" | "agentId" | "background"> & { labels?: Record<string, string> },
  role: Role,
  roots: Roots,
  extra: (root: Root) => string[],
  options: ResolveOptions = {},
): string[] {
  if (request.purpose !== "interactive") return [];
  const { root, managed } = resolve(request.cwd, roots, options);
  const added: string[] = [];
  if (root && (!request.background || role !== "worker")) {
    if (role === "lead") added.push(leadGuidance(request.agentId, extra(root)));
    added.push(root === "personal" ? GIT_PERSONAL : GIT, NAMING, PAGES);
    if (managed || (real(request.cwd) ?? request.cwd).includes("/.worktrees/")) added.push(WORKTREE);
  }
  if (role !== "lead" && role !== "worker" && role !== "unknown") added.push(STAGES[role]);
  else if (role !== "lead") {
    const warning = stageWarning(request.labels ?? {}, request.background);
    if (warning) added.push(warning);
  }
  return added;
}

export function agentRequest(
  request: PluginSessionOpenRequest,
  roots: Roots,
  extra: (root: Root) => string[],
  options: ResolveOptions = {},
): PluginSessionOpenRequest {
  const role = roleOf(request);
  const added = additions(request, role, roots, extra, options);
  return {
    ...request,
    env: { ...request.env, PASEO_FLOW_ROLE: role },
    ...(added.length ? { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ...added] } : {}),
  };
}
