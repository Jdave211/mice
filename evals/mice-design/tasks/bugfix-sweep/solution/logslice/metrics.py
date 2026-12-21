"""Aggregate metrics for selected log records."""

from __future__ import annotations

import math
from collections import Counter

from .models import LEVELS, LogRecord


def percentile(values: list[int], p: float) -> float:
    """Return the nearest-rank percentile for p in the inclusive range 0..100.

    Raises ValueError for an empty sample or an out-of-range percentile.
    """
    if not 0 <= p <= 100:
        raise ValueError("percentile must be between 0 and 100")
    ordered = sorted(values)
    if not ordered:
        raise ValueError("percentile requires at least one value")
    rank = math.ceil(len(ordered) * p / 100.0)
    index = max(0, rank - 1)
    return float(ordered[index])


def summarize(records: list[LogRecord]) -> dict[str, object]:
    """Build a JSON-serializable summary of the supplied records."""
    total = len(records)
    levels = Counter(record.level for record in records)
    durations = [record.duration_ms for record in records]
    errors = levels.get("ERROR", 0) + levels.get("CRITICAL", 0)
    service_counts = Counter(record.service for record in records)
    top_services = [
        {"service": name, "count": count}
        for name, count in sorted(service_counts.items(), key=lambda item: (-item[1], item[0]))[:3]
    ]
    return {
        "total": total,
        "by_level": {level: levels.get(level, 0) for level in LEVELS},
        "error_rate": (errors / total) if total else 0.0,
        "p50_ms": percentile(durations, 50) if total else 0.0,
        "p95_ms": percentile(durations, 95) if total else 0.0,
        "p99_ms": percentile(durations, 99) if total else 0.0,
        "max_ms": max(durations) if total else 0,
        "top_services": top_services,
    }
