import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIGITS = "1234" + "5678"  # built at runtime so this file itself passes leak-check
SCRIPT = ROOT / "scripts" / "leak-check"


def run(path: Path) -> subprocess.CompletedProcess:
    return subprocess.run([str(SCRIPT), str(path)], cwd=ROOT, capture_output=True, text=True)


class LeakCheckLockfiles(unittest.TestCase):
    def test_bun_lock_integrity_digits_are_skipped(self):
        with tempfile.TemporaryDirectory() as d:
            lock = Path(d) / "bun.lock"
            lock.write_text('"x": ["x@1.0.0", "", {}, "sha512-ab' + DIGITS + 'cd=="],\n')
            self.assertEqual(run(lock).returncode, 0, run(lock).stdout)

    def test_same_digits_in_another_file_still_fail(self):
        with tempfile.TemporaryDirectory() as d:
            other = Path(d) / "notes.txt"
            other.write_text("id " + DIGITS + "\n")
            self.assertNotEqual(run(other).returncode, 0)


if __name__ == "__main__":
    unittest.main()
