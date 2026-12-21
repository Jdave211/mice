import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


def run_cli(*args):
    return subprocess.run(
        [sys.executable, "-m", "shelflog", *args],
        capture_output=True,
        text=True,
    )


class CliTests(unittest.TestCase):
    def test_add_list_and_remove_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "catalog.json")
            added = run_cli("--db", db, "add", "B-1", "First", "--author", "Ada", "--year", "1999", "--tags", "Classics, sci")
            self.assertEqual(added.returncode, 0, added.stderr)
            added = run_cli("--db", db, "add", "B-2", "Second", "--author", "Ben", "--year", "2005", "--tags", "scifi")
            self.assertEqual(added.returncode, 0, added.stderr)

            listing = run_cli("--db", db, "list", "--tag", "SCIFI", "--format", "json")
            self.assertEqual(listing.returncode, 0, listing.stderr)
            parsed = json.loads(listing.stdout)
            self.assertEqual([item["book_id"] for item in parsed], ["B-2"])
            self.assertEqual(parsed[0]["title"], "Second")

            removed = run_cli("--db", db, "remove", "B-2")
            self.assertEqual(removed.returncode, 0, removed.stderr)
            listing = run_cli("--db", db, "list", "--format", "json")
            self.assertEqual([item["book_id"] for item in json.loads(listing.stdout)], ["B-1"])

    def test_errors_return_exit_code_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "catalog.json")
            run_cli("--db", db, "add", "B-1", "First", "--author", "Ada", "--year", "1999")
            duplicate = run_cli("--db", db, "add", "B-1", "Again", "--author", "Ada", "--year", "1999")
            self.assertEqual(duplicate.returncode, 2)
            self.assertIn("shelflog:", duplicate.stderr)
            missing = run_cli("--db", db, "remove", "missing")
            self.assertEqual(missing.returncode, 2)


if __name__ == "__main__":
    unittest.main()
