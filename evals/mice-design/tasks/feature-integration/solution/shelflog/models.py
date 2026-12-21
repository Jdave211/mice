"""Catalog data types and error hierarchy."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class ShelflogError(Exception):
    """Base class for expected user-facing shelflog failures."""


class ValidationError(ShelflogError):
    """Raised when user input or stored data is invalid."""


class DuplicateBook(ShelflogError):
    """Raised when adding a book whose id already exists."""


class BookNotFound(ShelflogError):
    """Raised when a requested book id is not in the catalog."""


def _parse_iso_date(raw: object, field: str) -> date:
    if not isinstance(raw, str) or not _DATE_RE.fullmatch(raw.strip()):
        raise ValidationError(f"{field} must be a YYYY-MM-DD date")
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ValidationError(f"invalid {field}: {raw!r}") from exc


@dataclass(frozen=True)
class Loan:
    borrower: str
    checked_out: date
    due_date: date

    def to_dict(self) -> dict[str, str]:
        return {
            "borrower": self.borrower,
            "checked_out": self.checked_out.isoformat(),
            "due_date": self.due_date.isoformat(),
        }

    @classmethod
    def from_dict(cls, data: object) -> "Loan":
        if not isinstance(data, dict):
            raise ValidationError("loan entry must be an object")
        borrower = data.get("borrower")
        if not isinstance(borrower, str) or not borrower.strip():
            raise ValidationError("loan borrower must be a non-empty string")
        checked_out = _parse_iso_date(data.get("checked_out"), "loan checked_out")
        due_date = _parse_iso_date(data.get("due_date"), "loan due_date")
        if due_date < checked_out:
            raise ValidationError("loan due_date cannot precede checked_out")
        return cls(borrower=borrower.strip(), checked_out=checked_out, due_date=due_date)


@dataclass(frozen=True)
class Book:
    book_id: str
    title: str
    author: str
    year: int
    tags: tuple[str, ...] = ()
    loan: Loan | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "book_id": self.book_id,
            "title": self.title,
            "author": self.author,
            "year": self.year,
            "tags": list(self.tags),
            "loan": None if self.loan is None else self.loan.to_dict(),
        }

    @classmethod
    def from_dict(cls, data: object) -> "Book":
        if not isinstance(data, dict):
            raise ValidationError("catalog book entry must be an object")
        try:
            book_id = data["book_id"]
            title = data["title"]
            author = data["author"]
            year = data["year"]
            tags = data.get("tags", [])
        except KeyError as exc:
            raise ValidationError(f"catalog book entry missing field {exc.args[0]!r}") from exc
        if not isinstance(book_id, str) or not book_id.strip():
            raise ValidationError("book_id must be a non-empty string")
        if not isinstance(title, str) or not title.strip():
            raise ValidationError("title must be a non-empty string")
        if not isinstance(author, str) or not author.strip():
            raise ValidationError("author must be a non-empty string")
        if isinstance(year, bool) or not isinstance(year, int):
            raise ValidationError("year must be an integer")
        if not isinstance(tags, (list, tuple)) or not all(isinstance(tag, str) for tag in tags):
            raise ValidationError("tags must be a list of strings")
        loan_data = data.get("loan")
        loan = None if loan_data is None else Loan.from_dict(loan_data)
        return cls(
            book_id=book_id.strip(),
            title=title.strip(),
            author=author.strip(),
            year=year,
            tags=tuple(tags),
            loan=loan,
        )
