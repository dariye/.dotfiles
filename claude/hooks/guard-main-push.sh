#!/usr/bin/env python3
"""PreToolUse(Bash): ask the user before anything that lands on main/master or leaves the machine via git.

Asks for: git push, except option (b): a plain push of the current branch to origin when that branch
already has an OPEN PR authored by the user (GitHub is the approval record), and the draft-PR exception: inside a
Paseo worktree (path contains /.worktrees/), the first push of a non-main branch to origin/<same branch> (plain or -u);
gh pr create, except `gh pr create --draft` from such a worktree branch; gh pr merge; and commit-like git commands (commit, merge,
cherry-pick, revert, rebase, am) when the branch is main/master or the command switches to it.
Everything else passes, so allow-all / bypass modes are not interrupted.
Unmarked shells use the legacy rules above. For Paseo agents, pushes and draft creation
require a lead role and a clean review of the resolved checkout's HEAD just before
the command runs. The record is unsigned: a lead can write a false one.
Detection uses command text only. It does not see commands hidden in bash -c or sh -c,
aliases or full paths to git. For marked agents, detection tokenizes shell segments
after removing heredoc bodies. It does not interpret shell expansions.
"""
import json, os, re, shlex, subprocess, sys

data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command") or ""
cwd = data.get("cwd") or os.getcwd()


def ask(reason: str) -> None:
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse",
                      "permissionDecision": "ask", "permissionDecisionReason": reason}}))
    sys.exit(0)


# Drop heredoc bodies, then quoted strings (keep the quotes' place as a space).
code = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\s*(\n|$)", "\n", cmd, flags=re.S)
code = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", " ", code)

GIT = r"(?:^|[;&|(`\s])git(?:\s+-[cC]\s+\S+)*\s+"


def git(d, *args):
    try:
        return subprocess.run(["git", "-C", d, *args], capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        return ""


def repo_dir(segment: str) -> str:
    """git -C <dir> in this segment, else the last `cd <dir>` before it, else the session cwd."""
    m = re.findall(r"git\s+-C\s+(\S+)", segment)
    d = m[-1] if m else None
    if d is None:
        before = cmd[: cmd.find(segment)] if segment in cmd else ""
        cds = re.findall(r"(?:^|[;&|\s])cd\s+([^\s;&|]+)", before)
        d = cds[-1] if cds else cwd
    assigns = dict(re.findall(r"(?:^|[;&\s])([A-Za-z_]\w*)=([^\s;&|]+)", cmd))
    d = re.sub(r"\$\{?(\w+)\}?", lambda v: assigns.get(v.group(1), os.environ.get(v.group(1), v.group(0))), d)
    d = os.path.expanduser(d.strip("'\""))
    return d if os.path.isabs(d) else os.path.join(cwd, d)


def in_worktree(d: str) -> bool:
    top = git(d, "rev-parse", "--show-toplevel")
    return "/.worktrees/" in (top or d) + "/"


def approved_draft_pr(segment: str):
    """`gh pr create --draft` from a non-main branch of a Paseo worktree passes; anything else is a reason to ask."""
    try:
        argv = shlex.split(segment)
    except ValueError:
        return "gh pr create (could not parse)"
    if not any(a in ("--draft", "-d") for a in argv):
        return "gh pr create without --draft needs the user's approval (drafts from Paseo worktrees pass)."
    if any(a == "--web" or a == "-w" or a.startswith("--head") or a == "-H" for a in argv):
        return "gh pr create with --web/--head needs the user's approval."
    d = repo_dir(segment)
    branch = git(d, "symbolic-ref", "--short", "HEAD")
    if not branch or branch in ("main", "master"):
        return f"gh pr create from {branch or 'an unknown branch'} needs the user's approval."
    if not in_worktree(d):
        return "gh pr create --draft outside a Paseo worktree needs the user's approval."
    return None


def approved_push(segment: str):
    """Option (b): a plain push of the current branch to origin passes when that branch has an OPEN PR
    authored by the gh user (the user's yes to the PR = their yes to fix pushes until merge). Else a reason to ask."""
    try:
        argv = shlex.split(segment)
    except ValueError:
        return "git push (could not parse)"
    i = argv.index("push")
    args = argv[i + 1:]
    flags = [a for a in args if a.startswith("-")]
    if any(a not in ("-u", "--set-upstream") for a in flags):
        return "git push with flags (force/all/tags/delete) needs the user's approval."
    args = [a for a in args if not a.startswith("-")]
    d = repo_dir(segment)
    branch = git(d, "symbolic-ref", "--short", "HEAD")
    if not branch or branch in ("main", "master"):
        return f"git push from {branch or 'an unknown branch'} needs the user's approval."
    if args and args[0] != "origin":
        return "git push to a remote other than origin needs the user's approval."
    if len(args) > 2 or (len(args) == 2 and args[1] not in (branch, "HEAD", f"HEAD:{branch}", f"{branch}:{branch}")):
        return "git push of another ref needs the user's approval."
    if len(args) < 2:  # bare push / push origin: upstream must be origin/<same branch>
        up = git(d, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
        if up and up != f"origin/{branch}":
            return f"git push would go to {up}: needs the user's approval."
    try:
        me = subprocess.run(["gh", "api", "user", "--jq", ".login"], capture_output=True, text=True, timeout=8, cwd=d).stdout.strip()
        pr = subprocess.run(["gh", "pr", "view", branch, "--json", "state,author,number"], capture_output=True, text=True, timeout=8, cwd=d)
        info = json.loads(pr.stdout) if pr.returncode == 0 else {}
    except Exception:
        return "git push: could not check the PR; needs the user's approval."
    if info.get("state") == "OPEN" and me and (info.get("author") or {}).get("login") == me:
        return None
    # Draft-PR exception: the lead's first push of a worktree branch (the user's plan approval + a clean review
    # cover push + draft PR; marking ready and merging stay the user's). Needs the explicit origin <branch> form.
    if in_worktree(d) and len(args) == 2 and not info:
        return None
    if flags:
        return "git push -u outside a Paseo worktree needs the user's approval."
    return f"git push of {branch}: no open PR of yours for it yet, so this needs the user's approval."


def review_clean(d: str):
    top = git(d, "rev-parse", "--show-toplevel")
    head = git(d, "rev-parse", "HEAD")
    if not top or not head:
        return "Could not resolve the checkout and its HEAD for review."
    report = os.path.join(top, ".handoff", "review.md")
    try:
        with open(report, encoding="utf-8") as file:
            lines = file.read().splitlines()
    except (OSError, UnicodeError):
        return f"Missing or unreadable review record: {report}."
    reviewed = [i for i, line in enumerate(lines) if line.startswith("Reviewed:")]
    if not reviewed or not re.fullmatch(r"Reviewed: [0-9a-fA-F]{40}", lines[reviewed[-1]]):
        return f"The last Reviewed line in {report} must contain a full SHA."
    index = reviewed[-1]
    if lines[index] != f"Reviewed: {head}":
        return f"The last review in {report} does not match HEAD ({head})."
    if lines[index + 1:index + 2] != ["Open: 0 blocker, 0 should-fix"]:
        return f"The last review in {report} must have zero blockers and should-fix findings."
    if any(line.startswith("Open:") for line in lines[index + 2:]):
        return f"The last review in {report} contains an extra Open line."
    return None


# Literal shell words only: no expansion, redirection or command operators.
SHELL_WORD = r"""(?:[a-zA-Z0-9_./:=+,@%!-]|'[^']*'|"[^"$`\\!]*")+"""
SINGLE_COMMAND = re.compile(rf"{SHELL_WORD}(?:[ \t]+{SHELL_WORD})*")


# Only known flags can pass automatically. Consume option values before testing for draft.
PR_VALUE_FLAGS = frozenset({
    "-a", "--assignee", "--attach", "-B", "--base", "-b", "--body", "-F", "--body-file",
    "-l", "--label", "-m", "--milestone", "-p", "--project", "--recover", "-r", "--reviewer",
    "-T", "--template", "-t", "--title",
})
PR_SWITCHES = frozenset({
    "--dry-run", "-e", "--editor", "-f", "--fill", "--fill-first", "--fill-verbose",
    "--no-maintainer-edit",
})


def draft_flag_error(args):
    has_draft = False
    remaining = iter(args)
    for arg in remaining:
        if arg in ("--draft", "-d"):
            has_draft = True
        elif arg in PR_SWITCHES:
            continue
        else:
            flag, equals, _ = arg.partition("=")
            if flag not in PR_VALUE_FLAGS:
                return f"Draft creation needs approval for argument {arg!r}."
            if not equals and next(remaining, None) is None:
                return f"Draft creation requires a value for {flag}."
    if not has_draft:
        return "Use gh pr create with a standalone --draft or -d flag."
    return None


def approved_agent_command(kind: str, argv: list[str]):
    role = os.environ.get("PASEO_FLOW_ROLE")
    if role != "lead":
        return f"{kind} requires the lead role (current role: {role or 'unset'})."
    if not SINGLE_COMMAND.fullmatch(cmd.strip()):
        return f"Run {kind} as a single command with literal arguments."
    d = cwd
    if kind == "git push":
        if argv[:2] == ["git", "-C"] and len(argv) >= 5:
            d = os.path.join(cwd, argv[2])
            argv = ["git", *argv[3:]]
        if argv[:2] != ["git", "push"]:
            return "Use git [-C <dir>] push [-u|--set-upstream] origin <branch>."
        args = argv[2:]
        if args[:1] in (["-u"], ["--set-upstream"]):
            args = args[1:]
        if len(args) != 2 or args[0] != "origin":
            return "Specify origin and the current branch explicitly."
    else:
        if argv[:3] != ["gh", "pr", "create"]:
            return "Use gh pr create --draft as its own command without global options."
        reason = draft_flag_error(argv[3:])
        if reason:
            return reason
    branch = git(d, "symbolic-ref", "--short", "HEAD")
    if not branch or branch in ("main", "master"):
        return f"{kind} from {branch or 'an unknown branch'} needs the user's approval."
    if kind == "git push" and args[1] != branch:
        return f"Push only the current branch ({branch})."
    return review_clean(d)


def agent_segments(command: str):
    # Mask quoted and escaped punctuation before finding segment boundaries.
    protected = re.sub(r"""'[^']*'|"(?:\\.|[^"\\])*"|\\[\s\S]""",
                       lambda match: " " * len(match[0]), command)
    start = 0
    for boundary in re.finditer(r"[;&|()\n]", protected):
        yield command[start:boundary.start()]
        start = boundary.end()
    yield command[start:]


def contains_in_order(argv, *words):
    remaining = iter(argv)
    return all(word in remaining for word in words)


nohd = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\s*(\n|$)", "\n", cmd, flags=re.S)
agent = bool(os.environ.get("PASEO_AGENT_ID"))
if agent:
    for seg in agent_segments(nohd):
        lexer = shlex.shlex(seg, posix=True, punctuation_chars="<>")
        lexer.whitespace_split = True
        lexer.commenters = ""
        try:
            argv = list(lexer)
        except ValueError:
            ask("Could not parse the shell command. Run it with literal arguments.")
        if contains_in_order(argv, "git", "push"):
            reason = approved_agent_command("git push", argv)
            if reason:
                ask(reason)
        if contains_in_order(argv, "gh", "pr", "create"):
            reason = approved_agent_command("gh pr create", argv)
            if reason:
                ask(reason)
else:
    for seg in re.split(r"&&|\|\||;|\||\n", nohd):
        bare = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", " ", seg)
        if re.search(GIT + r"push(\s|$)", " " + bare):
            reason = approved_push(seg.strip())
            if reason:
                ask(reason)
if re.search(r"(?:^|[;&|(`\s])gh\s+pr\s+merge(\s|$)", code):
    ask("gh pr merge lands on main: needs the user's approval.")
if not agent:
    for seg in re.split(r"&&|\|\||;|\||\n", nohd):
        bare = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", " ", seg)
        if re.search(r"(?:^|[(`\s])gh\s+pr\s+create(\s|$)", " " + bare):
            reason = approved_draft_pr(seg.strip())
            if reason:
                ask(reason)

if re.search(GIT + r"(commit|merge|cherry-pick|revert|rebase|am)(\s|$)", code):
    if re.search(GIT + r"(switch|checkout)\s+(-\S+\s+)*(main|master)(\s|;|&|$)", code):
        ask("switching to main/master and committing needs the user's approval.")
    # Repo dir: git -C <dir>, else the last `cd <dir>`, else the session cwd; resolve VAR=... assignments.
    assigns = dict(re.findall(r"(?:^|[;&\s])([A-Za-z_]\w*)=([^\s;&|]+)", cmd))
    m = re.findall(r"git\s+-C\s+([^\s;&|]+)", code) or re.findall(r"(?:^|[;&|\s])cd\s+([^\s;&|]+)", code)
    d = m[-1] if m else cwd
    d = re.sub(r"\$\{?(\w+)\}?", lambda v: assigns.get(v.group(1), os.environ.get(v.group(1), v.group(0))), d)
    d = os.path.expanduser(d.strip("'\""))
    if not os.path.isabs(d):
        d = os.path.join(cwd, d)
    try:
        branch = subprocess.run(["git", "-C", d, "symbolic-ref", "--short", "HEAD"],
                                capture_output=True, text=True, timeout=5).stdout.strip()
    except Exception:
        branch = ""
    if branch in ("main", "master"):
        ask(f"git commit/merge on {branch} needs the user's approval (use a branch instead).")
    if not branch and "$" in d:
        ask(f"git commit: could not tell the branch in {d}; confirm it is not main.")
sys.exit(0)
