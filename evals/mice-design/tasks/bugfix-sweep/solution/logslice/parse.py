"""Parse timestamps, durations, and JSON-lines log records."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from .models import LEVELS, LineError, LogRecord, ParseResult

UTC = timezone.utc
_DURATION = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(ms|s|m)\s*$", re.IGNORECASE)
_UNIT_MS = {"ms": Decimal(1), "s": Decimal(1000), "m": Decimal(60000)}


def parse_timestamp(raw: str) -> datetime:
    """Parse an ISO-8601 timestamp and return an aware UTC datetime.

    A trailing Z means UTC. Explicit numeric offsets are converted to UTC.
    A timestamp without an offset is interpreted as UTC.
    """
    text = str(raw).strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise ValueError(f"invalid timestamp: {raw!r}") from exc
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def parse_duration_ms(raw: str) -> int:
    """Parse a duration such as 250ms, 1.5s, or 2m into whole milliseconds."""
    match = _DURATION.match(str(raw))
    if not match:
        raise ValueError(f"invalid duration: {raw!r}")
    number, unit = match.groups()
    try:
        value = Decimal(number)
    except InvalidOperation as exc:
        raise ValueError(f"invalid duration: {raw!r}") from exc
    result = (value * _UNIT_MS[unit.lower()]).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    return int(result)


def parse_jsonl(text: str) -> ParseResult:
    """Parse JSON-lines text.

    Blank lines are ignored. Each non-blank line must be a JSON object with
    timestamp, level, service, and optional message and duration fields.
    Malformed lines are collected as LineError entries instead of aborting.
    """
    records: list[LogRecord] = []
    errors: list[LineError] = []
    for number, raw in enumerate(text.splitlines(), start=1):
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("record must be a JSON object")
            timestamp = parse_timestamp(data["timestamp"])
            level = str(data.get("level", "INFO")).strip().upper()
            if level not in LEVELS:
                raise ValueError(f"unknown level: {level!r}")
            service = str(data["service"]).strip()
            if not service:
                raise ValueError("service must not be empty")
            message = str(data.get("message", ""))
            duration = parse_duration_ms(data.get("duration", "0ms"))
            records.append(
                LogRecord(
                    timestamp=timestamp,
                    level=level,
                    service=service,
                    message=message,
                    duration_ms=duration,
                )
            )
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            errors.append(LineError(message=str(exc), line=number))
    return ParseResult(records=tuple(records), errors=tuple(errors))
