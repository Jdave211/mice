import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


def run_cli(*args):
    return subprocess.run(
        [sys.executable, "-m", "txtsearch", *args],
        capture_output=True,
        text=True,
    )


class CliTests(unittest.TestCase):
    def test_add_search_list_remove_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = str(Path(tmp) / "index.json")
            added = run_cli("--store", store, "add", "d1", "Alpha", "alpha beta")
            self.assertEqual(added.returncode, 0, added.stderr)
            self.assertEqual(added.stdout, "added d1\n")
            added = run_cli("--store", store, "add", "d2", "Beta", "beta")
            self.assertEqual(added.returncode, 0, added.stderr)

            searched = run_cli("--store", store, "search", "alpha beta")
            self.assertEqual(searched.returncode, 0, searched.stderr)
            self.assertEqual(searched.stdout, "d1\t3\tAlpha\n")
            limited = run_cli("--store", store, "search", "beta", "--limit", "1")
            self.assertEqual(limited.returncode, 0, limited.stderr)
            self.assertEqual(len(limited.stdout.splitlines()), 1)

            listed = run_cli("--store", store, "list")
            self.assertEqual(listed.returncode, 0, listed.stderr)
            self.assertEqual(listed.stdout, "d1\tAlpha\nd2\tBeta\n")
            removed = run_cli("--store", store, "remove", "d1")
            self.assertEqual(removed.returncode, 0, removed.stderr)
            self.assertEqual(removed.stdout, "removed d1\n")

    def test_errors_return_exit_code_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = str(Path(tmp) / "index.json")
            run_cli("--store", store, "add", "d1", "Alpha", "one")
            duplicate = run_cli("--store", store, "add", "d1", "Alpha", "one")
            self.assertEqual(duplicate.returncode, 2)
            self.assertIn("txtsearch:", duplicate.stderr)
            missing = run_cli("--store", store, "remove", "nope")
            self.assertEqual(missing.returncode, 2)
            search = run_cli("--store", store, "search", "alpha", "--limit", "-1")
            self.assertEqual(search.returncode, 2)


if __name__ == "__main__":
    unittest.main()
