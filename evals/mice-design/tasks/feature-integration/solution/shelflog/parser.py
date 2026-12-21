"""Parsing helpers for command-line and catalog input."""

from __future__ import annotations

import re
from datetime import date

from .models import ValidationError

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def parse_tags(raw: str | None) -> tuple[str, ...]:
    """Split comma-separated tags, trim them, case-fold, and deduplicate."""
    if raw is None:
        return ()
    tags: list[str] = []
    seen: set[str] = set()
    for piece in raw.split(","):
        tag = piece.strip().casefold()
        if tag and tag not in seen:
            seen.add(tag)
            tags.append(tag)
    return tuple(tags)


def parse_year(raw: str | int) -> int:
    """Parse a four-digit publication year within a reasonable range."""
    if isinstance(raw, bool):
        raise ValidationError("year must be an integer")
    try:
        year = int(str(raw).strip())
    except (TypeError, ValueError) as exc:
        raise ValidationError(f"invalid year: {raw!r}") from exc
    if not 1000 <= year <= 2999:
        raise ValidationError("year must be between 1000 and 2999")
    return year


def parse_date(raw: str) -> date:
    """Parse a strict YYYY-MM-DD date."""
    if not isinstance(raw, str) or not _DATE_RE.fullmatch(raw.strip()):
        raise ValidationError(f"invalid date: {raw!r}")
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ValidationError(f"invalid date: {raw!r}") from exc
