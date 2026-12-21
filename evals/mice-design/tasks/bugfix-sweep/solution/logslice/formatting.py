"""Render selected records and summaries as table, JSON, or CSV."""

from __future__ import annotations

import csv
import io
import json
from datetime import timezone

from .models import LogRecord

UTC = timezone.utc


def _iso(record: LogRecord) -> str:
    return record.timestamp.astimezone(UTC).isoformat().replace("+00:00", "Z")


def render_csv(records: list[LogRecord]) -> str:
    """Render records as CSV with a header row and a trailing newline."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["timestamp", "level", "service", "message", "duration_ms"])
    for record in records:
        writer.writerow(
            [
                _iso(record),
                record.level,
                record.service,
                record.message,
                record.duration_ms,
            ]
        )
    return buffer.getvalue()


def format_table(summary: dict[str, object]) -> str:
    """Render an aggregate summary as a compact four-line table."""
    return "\n".join(
        [
            f"Records: {summary['total']}",
            f"Errors: {float(summary['error_rate']) * 100:.1f}%",
            f"p50={summary['p50_ms']}ms p95={summary['p95_ms']}ms p99={summary['p99_ms']}ms",
            "Services: "
            + (
                ", ".join(
                    f"{item['service']}={item['count']}"
                    for item in summary["top_services"]
                )
                or "none"
            ),
        ]
    ) + "\n"


def format_json(summary: dict[str, object]) -> str:
    """Render an aggregate summary as pretty-printed JSON."""
    return json.dumps(summary, indent=2, sort_keys=True) + "\n"
