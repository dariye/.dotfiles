#!/usr/bin/env python3
"""PreToolUse(Bash): ask the user before anything that lands on main/master or leaves the machine via git.

Asks for: git push, except option (b): a plain push of the current branch to origin when that branch
already has an OPEN PR authored by the user (GitHub is the approval record), and the draft-PR exception: inside a
Paseo worktree (path contains /.worktrees/), the first push of a non-main branch to origin/<same branch> (plain or -u);
gh pr create, except `gh pr create --draft` from such a worktree branch; gh pr merge; and commit-like git commands (commit, merge,
cherry-pick, revert, rebase, am) when the branch is main/master or the command switches to it.
Everything else passes, so allow-all / bypass modes are not interrupted.
Quoted strings and heredoc bodies are ignored, so a message that mentions "git push" passes.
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


nohd = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\s*(\n|$)", "\n", cmd, flags=re.S)
for seg in re.split(r"&&|\|\||;|\||\n", nohd):
    bare = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", " ", seg)
    if re.search(GIT + r"push(\s|$)", " " + bare):
        reason = approved_push(seg.strip())
        if reason:
            ask(reason)
if re.search(r"(?:^|[;&|(`\s])gh\s+pr\s+merge(\s|$)", code):
    ask("gh pr merge lands on main: needs the user's approval.")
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
