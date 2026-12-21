"""Filtering of parsed log records."""

from __future__ import annotations

from collections.abc import Iterable

from .models import LogRecord

LEVEL_ORDER = {
    "DEBUG": 10,
    "INFO": 20,
    "WARNING": 30,
    "ERROR": 40,
    "CRITICAL": 50,
}


def apply_filters(
    records: Iterable[LogRecord],
    *,
    min_level: str | None = None,
    min_duration_ms: int | None = None,
    contains: str | None = None,
    limit: int | None = None,
) -> list[LogRecord]:
    """Return records matching all supplied filters, preserving order.

    min_level keeps the named level and more severe levels. min_duration_ms is
    inclusive. contains matches a case-insensitive substring of message.
    limit keeps at most the first N records after all other filters run.
    """
    if min_level is not None:
        min_level = min_level.upper()
        if min_level not in LEVEL_ORDER:
            raise ValueError(f"unknown level: {min_level!r}")
    if min_duration_ms is not None and min_duration_ms < 0:
        raise ValueError("min_duration_ms must be non-negative")
    if limit is not None and limit < 0:
        raise ValueError("limit must be non-negative")

    selected = list(records)
    if limit is not None:
        selected = selected[:limit]
    if min_level is not None:
        threshold = LEVEL_ORDER[min_level]
        selected = [item for item in selected if LEVEL_ORDER[item.level] >= threshold]
    if min_duration_ms is not None:
        selected = [item for item in selected if item.duration_ms >= min_duration_ms]
    if contains is not None:
        needle = contains.casefold()
        selected = [item for item in selected if needle in item.message.casefold()]
    return selected
