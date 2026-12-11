import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
GUARD = ROOT / "claude/hooks/guard-main-push.sh"
HELPER = ROOT / "paseo/bin/agent-pre-push"


class GuardTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.env = {**os.environ, "HOME": str(self.home)}
        self.env.pop("PASEO_AGENT_ID", None)
        self.env.pop("PASEO_FLOW_ROLE", None)
        helper = self.home / ".paseo/bin/agent-pre-push"
        helper.parent.mkdir(parents=True)
        shutil.copy2(HELPER, helper)
        overlay = self.home / ".config/paseo/local.json"
        overlay.parent.mkdir(parents=True)
        overlay.write_text(json.dumps({"workRoot": str(self.home / "work"),
                                       "personalRoot": str(self.home)}))
        tools = self.home / "bin"
        tools.mkdir()
        gh = tools / "gh"
        gh.write_text("#!/bin/sh\n[ \"$1\" = api ] && echo user\n")
        gh.chmod(0o755)
        self.env["PATH"] = f"{tools}:{self.env['PATH']}"
        self.repo = self.make_repo(".worktrees/example")
        self.git(self.repo, "commit", "--allow-empty", "-m", "second")
        self.head = self.git(self.repo, "rev-parse", "HEAD")
        self.report = self.repo / ".handoff/review.md"
        self.report.parent.mkdir()

    def git(self, repo, *args):
        return subprocess.check_output(
            ["git", "-C", repo, *args], env=self.env, text=True
        ).strip()

    def make_repo(self, path):
        repo = self.home / path
        repo.mkdir(parents=True)
        self.git(repo, "init", "-b", "b")
        self.git(repo, "config", "user.name", "Test User")
        self.git(repo, "config", "user.email", "user@localhost")
        self.git(repo, "commit", "--allow-empty", "-m", path)
        return repo

    def clean(self, sha=None):
        return f"Reviewed: {sha or self.head}\nOpen: 0 blocker, 0 should-fix\n"

    def check(self, command, asks=False, role="lead", marked=True):
        env = self.env.copy()
        if marked:
            env["PASEO_AGENT_ID"] = "test-agent"
            if role is not None:
                env["PASEO_FLOW_ROLE"] = role
        result = subprocess.check_output(
            [GUARD], input=json.dumps({"cwd": str(self.repo), "tool_input": {"command": command}}),
            env=env, text=True,
        )
        if asks:
            output = json.loads(result)["hookSpecificOutput"]
            self.assertEqual(output["permissionDecision"], "ask")
            self.assertTrue(output["permissionDecisionReason"])
        else:
            self.assertEqual(result, "")

    def test_unmarked_legacy_path(self):
        self.report.write_text(self.clean("0" * 40))
        self.check("git push origin b", marked=False)
        self.check("gh pr create --draft", marked=False)
        self.check("git push origin other", asks=True, marked=False)
        self.check("gh pr create", asks=True, marked=False)

    def test_clean_report(self):
        self.report.write_text(self.clean("0" * 40) + self.clean())
        for command in ("git push origin b", "git push -u origin b",
                        f'git -C "{self.repo}" push --set-upstream origin b'):
            with self.subTest(command=command):
                self.check(command)

    def test_missing_or_invalid_report(self):
        self.check("git push origin b", asks=True)
        for report in (self.clean(self.git(self.repo, "rev-parse", "HEAD^")),
                       self.clean(self.head[:12]), self.clean().replace("0 blocker", "1 blocker"),
                       self.clean() + f"Reviewed: {self.head}\n",
                       self.clean() + "Open: 0 blocker, 0 should-fix\n"):
            with self.subTest(report=report):
                self.report.write_text(report)
                self.check("git push origin b", asks=True)

    def test_second_reader_cannot_clear_blocker(self):
        self.report.write_text(self.clean().replace("0 blocker", "1 blocker"))
        self.report.with_name("review-gemini.md").write_text(self.clean())
        self.check("git push origin b", asks=True)

    def test_role_and_command_restrictions(self):
        self.report.write_text(self.clean())
        for role in ("build", "worker", None):
            with self.subTest(role=role):
                self.check("git push origin b", role=role, asks=True)
        for command in ("git commit --allow-empty -m next && git push origin b",
                        "git push", "git push origin other", "git push origin b &"):
            with self.subTest(command=command):
                self.check(command, asks=True)
        self.git(self.repo, "switch", "-c", "main")
        self.check("git push origin main", asks=True)

    def test_push_via_dash_c_reads_the_target_checkouts_report(self):
        other = self.make_repo("other checkout")
        other_head = self.git(other, "rev-parse", "HEAD")
        self.assertNotEqual(other_head, self.head)
        other_report = other / ".handoff/review.md"
        other_report.parent.mkdir()
        other_report.write_text(self.clean(other_head))
        push = f'git -C "{other}" push origin b'

        self.check(push)
        self.check("git push origin b", asks=True)

        self.report.write_text(self.clean())
        other_report.unlink()
        self.check(push, asks=True)

        other_report.write_text(self.clean())
        self.check(push, asks=True)

    def test_draft_creation(self):
        self.check("gh pr create --draft", asks=True)
        self.report.write_text(self.clean())
        self.check("gh pr create --draft --title 'Draft; example'")
        body = self.report.with_name("pr-body.md")
        body.write_text("Tested with `git status`.\n")
        self.check(f'gh pr create --draft --title "Draft title" --body-file "{body}"')
        for command in ("gh pr create", "gh pr create --draft --web",
                        "gh pr create --draft --head b", "true && gh pr create --draft"):
            with self.subTest(command=command):
                self.check(command, asks=True)

    def test_push_detection_keeps_escaped_and_partially_quoted_paths_together(self):
        for command in (r'git -C /tmp/x/my\ repo push origin main',
                        r'git -C "/tmp/x"/my\ repo push origin main',
                        "git -C '/tmp/x'/x push origin main"):
            for role in ("worker", "lead"):
                with self.subTest(command=command, role=role):
                    self.check(command, asks=True, role=role)

    def test_quoted_mentions_do_not_trigger_push_check(self):
        self.check('echo "git push origin b"', role="worker")
        self.check('git commit -m "mention git push; keep notes"', role="worker")

    def test_unparseable_agent_command_asks(self):
        self.check("echo 'unfinished quote", asks=True)

    def test_draft_flag_must_be_standalone_and_use_current_repo(self):
        self.report.write_text(self.clean())
        self.check("gh pr create -d --title Draft")
        self.check("gh pr create --title Draft --draft")
        for command in (
            "gh pr create --draft -R owner/other",
            "gh -R owner/other pr create --draft",
            "gh pr create --draft --repo owner/other",
            "gh pr create --draft --repo=owner/other",
            "gh pr create --draft --draft=false",
            "gh pr create --draft -d=false",
            "gh pr create --draft -dw",
            "gh pr create --draft -fH b",
            "gh pr create --draft -fR owner/other",
            "gh pr create --draft -fd",
            "gh pr create --draft -w",
            "gh pr create --draft -H b",
            "gh pr create --title --draft",
            "gh pr create -t -d",
            "gh pr create -- --draft",
            "true&gh pr create --draft",
        ):
            with self.subTest(command=command):
                self.check(command, asks=True)

    def test_draft_creation_after_ampersand_requires_lead(self):
        self.check("true&gh pr create --draft", asks=True, role="build")

    def test_command_substitution_is_checked(self):
        for command in (
            "echo \x60git push origin main\x60",
            "x=\x60git push origin main\x60",
            'echo "$(git push origin main)"',
            'echo "\x60git push origin main\x60"',
        ):
            with self.subTest(command=command):
                self.check(command, asks=True, role="worker")

    def test_apostrophes_in_comments_do_not_hide_commands(self):
        self.check("# Let's push the branch\ngit push origin main\n# that's it",
                   asks=True, role="worker")

    def test_continuation_is_joined_before_tokenizing(self):
        for command in ("git \\\npush origin main", f"git -C {self.repo} \\\npush origin main"):
            with self.subTest(command=command):
                self.check(command, asks=True, role="worker")

    def test_only_real_subcommands_are_checked(self):
        for command in (
            "git stash push -u -m tag",
            "git log --grep push",
            "gh pr list --search create",
            f'git --work-tree "{self.repo}" -c core.pager=cat log --grep push',
        ):
            with self.subTest(command=command):
                self.check(command, role="worker")
        for command in (
            f'git --work-tree "{self.repo}" push origin main',
            "git --git-dir=.git push origin main",
            "git --unknown-option push origin main",
            "gh --unknown-option pr create --draft",
            "gh pr --unknown-option create --draft",
        ):
            with self.subTest(command=command):
                self.check(command, asks=True, role="worker")

    def test_reviewed_simple_commands_and_read_only_mentions_still_pass(self):
        self.report.write_text(self.clean())
        self.check(f'git -C "{self.repo}" push origin b')
        self.check(f'git -C "{self.repo}" push -u origin b')
        self.check("gh pr create --draft --title Draft")
        self.check('echo "git push"', role="worker")
        self.check("grep push", role="worker")
        self.check("git commit -F - <<EOF\ngit push origin main\nEOF", role="worker")

    def test_deep_nesting_asks_without_crashing(self):
        for depth in (65, 1200):
            with self.subTest(depth=depth):
                self.check("echo " + "$(" * depth + "git push origin main" + ")" * depth,
                           asks=True, role="worker")

    def test_malformed_agent_input_still_asks(self):
        self.check(True, asks=True, role="worker")

    def test_checks_every_git_and_gh_word(self):
        for command in (
            "env -u git git push origin main",
            "exec -a git git push origin main",
            "env -u gh gh pr create --title x",
        ):
            with self.subTest(command=command):
                self.check(command, asks=True, role="worker")

    def test_ansi_c_quoting_asks(self):
        self.check("echo $'\\''\ngit push origin main\necho '", asks=True, role="worker")

    def test_escaped_nested_backticks_ask(self):
        self.check("echo \x60echo \\\x60git push origin main\\\x60 \x60",
                   asks=True, role="worker")

    def test_parameter_expansion_with_hash_asks(self):
        for command in (
            "echo ${x:- #}; git push origin main",
            "echo ${x/ #/y}; git push origin main",
        ):
            with self.subTest(command=command):
                self.check(command, asks=True, role="worker")

    def test_substitutions_in_unquoted_heredocs_ask(self):
        for substitution in ("$(git push origin main)", "\x60git push origin main\x60"):
            with self.subTest(substitution=substitution):
                self.check(f"cat <<EOF\n{substitution}\nEOF", asks=True, role="worker")
                self.check(f"cat <<'EOF'\n{substitution}\nEOF", role="worker")

    def test_search_terms_do_not_trigger_unknown_option_approval(self):
        self.report.write_text(self.clean())
        for role in ("build", "lead"):
            for command in (
                "rg git -n src",
                "grep -rn git --include='*.md' .",
                'rg -i "gh" -t md',
                "git grep git -- '*.sh'",
                "git log --grep gh --oneline",
                "git --unknown-option status",
                "gh --unknown-option pr list",
                "gh pr --unknown-option list",
            ):
                with self.subTest(role=role, command=command):
                    self.check(command, role=role)

    def test_ordinary_shell_syntax_does_not_trigger_approval(self):
        self.report.write_text(self.clean())
        for role in ("build", "lead"):
            for command in (
                'echo "${HOME}"; ls  # list files',
                'git status; echo "${HOME}"; ls  # list files',
                'echo "${#arr[@]}" "${f##*/}"',
                "IFS=$'\\n' read -r line < f",
                "printf $'a\\n'",
                "grep -n '^# ' f",
                "cat > notes.md <<EOF\nToday is $(date)\nEOF",
            ):
                with self.subTest(role=role, command=command):
                    self.check(command, role=role)

    def test_process_substitution_in_parameter_default_asks(self):
        for role in ("build", "lead"):
            with self.subTest(role=role):
                self.check('echo ${x:-<(git push origin main)}', asks=True, role=role)

    def test_ansi_c_numeric_escapes_ask_but_control_escapes_pass(self):
        for role in ("build", "lead"):
            for escape in (r"\x67", r"\u0067", rf"\U{0x67:08x}", r"\147"):
                with self.subTest(role=role, escape=escape):
                    self.check(f"$'{escape}'it push origin main", asks=True, role=role)
            for command in (
                r"printf $'\\\x67'",
                r"printf $'\\x67 and \x67'",
            ):
                with self.subTest(role=role, command=command):
                    self.check(command, asks=True, role=role)
            for command in (
                r"printf $'\n'",
                r"printf $'\t'",
                r"IFS=$'\n' read -r line < f",
                r"printf $'\\x67'",
                r"printf $'a\\nb'",
            ):
                with self.subTest(role=role, command=command):
                    self.check(command, role=role)
