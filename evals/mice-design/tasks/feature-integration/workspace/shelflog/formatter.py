"""Human-readable and JSON renderers for book listings."""

from __future__ import annotations

import json
from datetime import date

from .models import Book


def format_table(books: list[Book], as_of: date | None = None) -> str:
    """Render books as a fixed-width table with a trailing newline."""
    if not books:
        return "No books.\n"
    headers = ("ID", "TITLE", "AUTHOR", "YEAR", "TAGS")
    rows = [
        (
            book.book_id,
            book.title,
            book.author,
            str(book.year),
            ",".join(book.tags),
        )
        for book in books
    ]
    widths = [
        max(len(headers[index]), *(len(row[index]) for row in rows))
        for index in range(len(headers))
    ]
    lines = ["  ".join(header.ljust(widths[index]) for index, header in enumerate(headers)).rstrip()]
    for row in rows:
        lines.append("  ".join(value.ljust(widths[index]) for index, value in enumerate(row)).rstrip())
    return "\n".join(lines) + "\n"


def format_json(books: list[Book], as_of: date | None = None) -> str:
    """Render books as a pretty-printed JSON array."""
    return json.dumps([book.to_dict() for book in books], indent=2, sort_keys=True) + "\n"
