import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "data" / "sample.csv"

EXPECTED_SAMPLE = (
    "Expenses: 6\n"
    "Total: $697.50\n"
    "Flagged: 2\n"
    "By category:\n"
    "  lodging: 1 ($320.00)\n"
    "  meals: 2 ($137.50)\n"
    "  other: 1 ($12.00)\n"
    "  supplies: 1 ($210.00)\n"
    "  transport: 1 ($18.00)\n"
    "Findings:\n"
    "  E-1003 [OVER_LIMIT] supplies limit is 20000 cents\n"
    "  E-1005 [OVER_LIMIT] meals limit is 7500 cents\n"
    "  E-1005 [MISSING_RECEIPT] receipt required for amounts of 2500 cents or more\n"
)


def run_cli(*args):
    return subprocess.run(
        [sys.executable, "-m", "expenseguard", *args],
        capture_output=True,
        text=True,
    )


class CliTests(unittest.TestCase):
    def test_sample_report_default_text(self):
        result = run_cli(str(SAMPLE))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, EXPECTED_SAMPLE)
        self.assertEqual(result.stderr, "")

    def test_row_and_file_errors_exit_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "bad.csv"
            bad.write_text(
                "expense_id,employee,merchant,category,amount,occurred_on,receipt\n"
                "E-1,Ana,Shop,meals,10.00,2026-03-02,yes\n"
                "E-2,Ben,Shop,meals,oops,2026-03-02,yes\n",
                encoding="utf-8",
            )
            result = run_cli(str(bad))
            self.assertEqual(result.returncode, 2)
            self.assertIn("bad.csv:3", result.stderr)
            missing = run_cli(str(Path(tmp) / "absent.csv"))
            self.assertEqual(missing.returncode, 2)


if __name__ == "__main__":
    unittest.main()
