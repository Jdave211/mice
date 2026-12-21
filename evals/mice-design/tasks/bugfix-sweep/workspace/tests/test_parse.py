import unittest
from datetime import datetime, timezone

from logslice.parse import parse_duration_ms, parse_jsonl, parse_timestamp


class ParseTests(unittest.TestCase):
    def test_zulu_and_naive_timestamps(self):
        self.assertEqual(
            parse_timestamp("2026-03-01T12:00:00Z"),
            datetime(2026, 3, 1, 12, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(
            parse_timestamp("2026-03-01T12:00:00"),
            datetime(2026, 3, 1, 12, 0, tzinfo=timezone.utc),
        )

    def test_numeric_offset_is_converted_to_utc(self):
        self.assertEqual(
            parse_timestamp("2026-03-01T02:30:00+02:00"),
            datetime(2026, 3, 1, 0, 30, tzinfo=timezone.utc),
        )
        self.assertEqual(
            parse_timestamp("2026-02-28T22:00:00-05:00"),
            datetime(2026, 3, 1, 3, 0, tzinfo=timezone.utc),
        )

    def test_duration_units(self):
        self.assertEqual(parse_duration_ms("250ms"), 250)
        self.assertEqual(parse_duration_ms("1.5s"), 1500)
        self.assertEqual(parse_duration_ms("2m"), 120000)
        with self.assertRaises(ValueError):
            parse_duration_ms("5h")

    def test_malformed_lines_are_collected(self):
        text = "\n".join(
            [
                '{"timestamp":"2026-03-01T00:00:00Z","level":"INFO","service":"api","duration":"12ms"}',
                "not json",
                "",
                '{"timestamp":"2026-03-01T00:00:01Z","level":"NOPE","service":"api"}',
                '{"timestamp":"2026-03-01T00:00:02Z","service":"worker","message":"done"}',
            ]
        )
        result = parse_jsonl(text)
        self.assertEqual(len(result.records), 2)
        self.assertEqual(result.records[1].service, "worker")
        self.assertEqual(result.records[1].duration_ms, 0)
        self.assertEqual([error.line for error in result.errors], [2, 4])


if __name__ == "__main__":
    unittest.main()
