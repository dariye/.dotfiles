import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / "paseo/bin"


class PrePushTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name).resolve()
        self.env = {**os.environ, "HOME": str(home)}
        self.env.pop("PASEO_AGENT_ID", None)
        self.env.pop("PASEO_FLOW_ROLE", None)
        for key in ("work", "personal"):
            (home / key).mkdir()
        overlay = home / ".config/paseo/local.json"
        overlay.parent.mkdir(parents=True)
        overlay.write_text(json.dumps({"workRoot": str(home / "work"),
                                       "personalRoot": str(home / "personal")}))
        self.repo = home / "personal/checkout"
        self.remote = home / "remote.git"
        self.hook = self.repo / ".git/hooks/pre-push"
        self.helper = home / ".paseo/bin/agent-pre-push"
        self.git("init", "--bare", self.remote, repo=home)
        self.git("init", "-b", "main", self.repo, repo=home)
        self.git("config", "user.name", "Test User")
        self.git("config", "user.email", "user@localhost")
        self.git("commit", "--allow-empty", "-m", "initial")
        self.git("branch", "feature")
        self.git("remote", "add", "origin", self.remote)

    def run_command(self, command, env=None, ok=True):
        result = subprocess.run(command, env=env or self.env, text=True, capture_output=True)
        if ok:
            self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def git(self, *args, repo=None, ok=True):
        return self.run_command(["git", "-C", repo or self.repo, *args], ok=ok).stdout.strip()

    def install(self, repo=None):
        return self.run_command([BIN / "project-init", repo or self.repo]).stdout

    def install_helper(self):
        self.helper.parent.mkdir(parents=True)
        shutil.copy2(BIN / "agent-pre-push", self.helper)

    def push(self, *refs, agent=False, role=None, succeeds=True):
        env = self.env.copy()
        if agent:
            env["PASEO_AGENT_ID"] = "test-agent"
        if role:
            env["PASEO_FLOW_ROLE"] = role
        before = self.git("show-ref", repo=self.remote, ok=False)
        result = self.run_command(["git", "-C", self.repo, "push", "origin", *refs],
                                  env=env, ok=succeeds)
        if not succeeds:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("the user can push from their own shell", result.stderr)
            self.assertEqual(self.git("show-ref", repo=self.remote, ok=False), before)
        return result.stderr

    def test_installs_in_main_checkout_and_is_idempotent(self):
        self.install()
        before = self.hook.stat()
        self.assertIn("paseo agent-pre-push wrapper", self.hook.read_text())
        self.assertIn("ok", self.install())
        self.assertEqual(self.hook.stat().st_mtime_ns, before.st_mtime_ns)

    def test_installs_from_linked_worktree(self):
        linked = self.repo.with_name("linked")
        self.git("worktree", "add", linked, "feature")
        self.install(linked)
        self.assertTrue(self.hook.is_file())

    def test_leaves_existing_hook_alone(self):
        self.hook.write_text("existing")
        self.assertIn("agent pushes are NOT guarded here", self.install())
        self.assertEqual(self.hook.read_text(), "existing")

    def test_leaves_dangling_symlink_alone(self):
        self.hook.symlink_to("missing")
        self.assertIn("agent pushes are NOT guarded here", self.install())
        self.assertEqual(os.readlink(self.hook), "missing")
        self.assertFalse(self.hook.exists())

    def test_leaves_configured_hook_path_alone(self):
        self.git("config", "core.hooksPath", "custom-hooks")
        self.assertIn("core.hooksPath is set: agent guard not installed", self.install())
        self.assertFalse((self.repo / "custom-hooks/pre-push").exists())
        self.assertFalse(self.hook.exists())

    def installer_wrapper(self):
        return (BIN / "project-init").read_bytes().split(b"<<'WRAPPER'\n", 1)[1].split(
            b"\nWRAPPER\n", 1
        )[0] + b"\n"

    def test_reports_tracked_wrapper_in_hook_path_ok(self):
        self.git("config", "core.hooksPath", ".githooks")
        hook = self.repo / ".githooks/pre-push"
        hook.parent.mkdir()
        wrapper = self.installer_wrapper()
        hook.write_bytes(wrapper)
        hook.chmod(0o755)
        self.assertIn(f"- pre-push hook at {hook}: ok", self.install().splitlines())
        self.assertEqual(hook.read_bytes(), wrapper)
        self.assertEqual(stat.S_IMODE(hook.stat().st_mode), 0o755)

    def test_tracked_dotfiles_wrapper_matches_installer(self):
        hook = ROOT / ".githooks/pre-push"
        self.assertTrue(hook.is_file())
        self.assertEqual(hook.read_bytes(), self.installer_wrapper())
        self.assertTrue(os.access(hook, os.X_OK))

    def test_unmarked_pushes_with_and_without_helper(self):
        self.install()
        self.push("feature", "main")
        self.install_helper()
        self.git("commit", "--allow-empty", "-m", "update")
        self.git("branch", "-f", "feature", "HEAD")
        self.push("feature", "main")

    # §6: only a lead pushes.
    def test_only_lead_can_push_feature(self):
        self.install()
        self.install_helper()
        for role in ("build", "worker", "unknown", None):
            with self.subTest(role=role):
                message = self.push("feature", agent=True, role=role, succeeds=False)
                self.assertIn(role or "did not mark", message)
        self.push("feature", agent=True, role="lead")

    def test_lead_cannot_update_or_delete_main(self):
        self.install()
        self.install_helper()
        self.push("main")
        self.git("commit", "--allow-empty", "-m", "update")
        self.git("branch", "-f", "feature", "HEAD")
        for refs in (("main",), ("HEAD:main",), (":main",), ("feature", "main")):
            with self.subTest(refs=refs):
                self.push(*refs, agent=True, role="lead", succeeds=False)
