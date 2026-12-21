import unittest

from logslice.metrics import percentile, summarize
from logslice.parse import parse_jsonl


class MetricsTests(unittest.TestCase):
    def test_percentile_nearest_rank(self):
        values = [10, 20, 30, 40]
        self.assertEqual(percentile(values, 50), 20.0)
        self.assertEqual(percentile(values, 95), 40.0)
        self.assertEqual(percentile(list(range(1, 21)), 95), 19.0)
        self.assertEqual(percentile(values, 100), 40.0)
        self.assertEqual(percentile(values, 0), 10.0)

    def test_percentile_validation(self):
        with self.assertRaises(ValueError):
            percentile([], 50)
        with self.assertRaises(ValueError):
            percentile([1], 101)

    def test_summarize_empty(self):
        summary = summarize([])
        self.assertEqual(summary["total"], 0)
        self.assertEqual(summary["error_rate"], 0.0)
        self.assertEqual(summary["p95_ms"], 0.0)
        self.assertEqual(summary["top_services"], [])

    def test_summarize_counts_and_ranking(self):
        text = "\n".join(
            [
                '{"timestamp":"2026-03-01T00:00:00Z","level":"ERROR","service":"zeta","duration":"100ms"}',
                '{"timestamp":"2026-03-01T00:00:01Z","level":"INFO","service":"alpha","duration":"300ms"}',
                '{"timestamp":"2026-03-01T00:00:02Z","level":"INFO","service":"alpha","duration":"200ms"}',
                '{"timestamp":"2026-03-01T00:00:03Z","level":"CRITICAL","service":"beta","duration":"400ms"}',
            ]
        )
        summary = summarize(list(parse_jsonl(text).records))
        self.assertEqual(summary["total"], 4)
        self.assertEqual(summary["by_level"]["INFO"], 2)
        self.assertEqual(summary["error_rate"], 0.5)
        self.assertEqual(summary["max_ms"], 400)
        self.assertEqual(summary["p95_ms"], 400.0)
        self.assertEqual(
            summary["top_services"],
            [{"service": "alpha", "count": 2}, {"service": "beta", "count": 1}, {"service": "zeta", "count": 1}],
        )


if __name__ == "__main__":
    unittest.main()
