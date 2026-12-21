"""Parsing helpers for command-line and catalog input."""

from __future__ import annotations

from .models import ValidationError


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
