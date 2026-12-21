import csv
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from logslice.formatting import format_json, format_table, render_csv
from logslice.metrics import summarize
from logslice.parse import parse_jsonl


def make_record(message="hello, world", service="api"):
    text = json.dumps(
        {
            "timestamp": "2026-03-01T00:00:00Z",
            "level": "INFO",
            "service": service,
            "message": message,
            "duration": "125ms",
        }
    )
    return parse_jsonl(text).records[0]


class FormattingAndCliTests(unittest.TestCase):
    def test_csv_quotes_commas_quotes_and_newlines(self):
        records = [
            make_record('disk, "full"\nretry', service="db,primary"),
            make_record("plain"),
        ]
        output = render_csv(records)
        rows = list(csv.reader(io.StringIO(output)))
        self.assertEqual(rows[0], ["timestamp", "level", "service", "message", "duration_ms"])
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1][2], "db,primary")
        self.assertEqual(rows[1][3], 'disk, "full"\nretry')
        self.assertEqual(rows[2][3], "plain")

    def test_table_and_json_renderers(self):
        records = [make_record("hello")]
        summary = summarize(records)
        table = format_table(summary)
        self.assertIn("Records: 1", table)
        self.assertIn("Errors: 0.0%", table)
        self.assertEqual(json.loads(format_json(summary)), summary)

    def test_cli_accepts_valid_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "app.jsonl"
            path.write_text(
                '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","message":"ok","duration":"5ms"}\n',
                encoding="utf-8",
            )
            result = subprocess.run(
                [sys.executable, "-m", "logslice", str(path), "--format", "json"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0)
            self.assertEqual(json.loads(result.stdout)["total"], 1)

    def test_cli_exits_nonzero_when_lines_are_malformed(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mixed.jsonl"
            path.write_text(
                "\n".join(
                    [
                        '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","message":"ok"}',
                        "this is not json",
                        '{"timestamp":"2026-03-01T00:00:02Z","level":"INFO","service":"api","message":"still ok"}',
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                [sys.executable, "-m", "logslice", str(path), "--format", "json"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 1)
            self.assertIn("line 2", result.stderr)
            self.assertEqual(json.loads(result.stdout)["total"], 2)


if __name__ == "__main__":
    unittest.main()
