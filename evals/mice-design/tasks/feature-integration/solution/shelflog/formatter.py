"""Human-readable and JSON renderers for book listings."""

from __future__ import annotations

import json
from datetime import date

from .models import Book


def _day(as_of: date | None) -> date:
    return date.today() if as_of is None else as_of


def _table_status(book: Book, day: date) -> str:
    if book.loan is None:
        return "available"
    if book.loan.due_date < day:
        return f"overdue {book.loan.due_date.isoformat()}"
    return f"due {book.loan.due_date.isoformat()}"


def _json_status(book: Book, day: date) -> str:
    if book.loan is None:
        return "available"
    if book.loan.due_date < day:
        return "overdue"
    return "checked_out"


def format_table(books: list[Book], as_of: date | None = None) -> str:
    """Render books as a fixed-width table with a status column."""
    if not books:
        return "No books.\n"
    day = _day(as_of)
    headers = ("ID", "TITLE", "AUTHOR", "YEAR", "TAGS", "STATUS")
    rows = [
        (
            book.book_id,
            book.title,
            book.author,
            str(book.year),
            ",".join(book.tags),
            _table_status(book, day),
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
    """Render books as a pretty-printed JSON array with loan status."""
    day = _day(as_of)
    payload = []
    for book in books:
        item = book.to_dict()
        item["status"] = _json_status(book, day)
        payload.append(item)
    return json.dumps(payload, indent=2, sort_keys=True) + "\n"
