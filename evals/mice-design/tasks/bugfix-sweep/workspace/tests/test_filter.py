import unittest

from logslice.filter import apply_filters
from logslice.parse import parse_jsonl


def records():
    text = "\n".join(
        [
            '{"timestamp":"2026-03-01T10:00:00Z","level":"INFO","service":"api","message":"ok","duration":"10ms"}',
            '{"timestamp":"2026-03-01T10:00:01Z","level":"WARNING","service":"api","message":"slow Disk","duration":"900ms"}',
            '{"timestamp":"2026-03-01T10:00:02Z","level":"ERROR","service":"db","message":"disk full","duration":"1200ms"}',
            '{"timestamp":"2026-03-01T10:00:03Z","level":"INFO","service":"worker","message":"retry disk","duration":"50ms"}',
        ]
    )
    return list(parse_jsonl(text).records)


class FilterTests(unittest.TestCase):
    def test_min_level_and_duration(self):
        selected = apply_filters(records(), min_level="WARNING", min_duration_ms=1000)
        self.assertEqual([item.service for item in selected], ["db"])

    def test_contains_is_case_insensitive(self):
        selected = apply_filters(records(), contains="DISK")
        self.assertEqual([item.duration_ms for item in selected], [900, 1200, 50])

    def test_limit_is_applied_after_filters(self):
        selected = apply_filters(records(), min_level="WARNING", contains="disk", limit=2)
        self.assertEqual([item.duration_ms for item in selected], [900, 1200])

    def test_invalid_arguments(self):
        with self.assertRaises(ValueError):
            apply_filters(records(), min_level="TRACE")
        with self.assertRaises(ValueError):
            apply_filters(records(), limit=-1)
        with self.assertRaises(ValueError):
            apply_filters(records(), min_duration_ms=-5)


if __name__ == "__main__":
    unittest.main()
