"""Persistent in-memory library catalog backed by a JSON file."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import date, datetime, timedelta
from pathlib import Path

from .models import (
    Book,
    BookNotFound,
    DuplicateBook,
    Loan,
    ShelflogError,
    ValidationError,
)
from .parser import parse_year


class Library:
    """A catalog loaded from and saved to one JSON file.

    The catalog file format is version 1: an object with ``version`` and a
    ``books`` list. An absent path is treated as an empty library.
    """

    def __init__(self, path: str | Path, clock=date.today):
        self.path = Path(path)
        self.clock = clock
        self._books: dict[str, Book] = {}
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ShelflogError(f"cannot read catalog {self.path}: {exc}") from exc
        if not isinstance(data, dict) or data.get("version") != 1:
            raise ShelflogError("unsupported catalog format")
        entries = data.get("books")
        if not isinstance(entries, list):
            raise ShelflogError("catalog books must be a list")
        for entry in entries:
            book = Book.from_dict(entry)
            book_id = book.book_id
            if book_id in self._books:
                raise ShelflogError(f"duplicate book id in catalog: {book_id}")
            self._books[book_id] = book

    def _save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "version": 1,
                "books": [book.to_dict() for book in self.list()],
            }
            temp = self.path.with_name(self.path.name + ".tmp")
            temp.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
            temp.replace(self.path)
        except OSError as exc:
            raise ShelflogError(f"cannot write catalog {self.path}: {exc}") from exc

    @staticmethod
    def _clean_tags(tags: tuple[str, ...] | list[str]) -> tuple[str, ...]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in tags:
            if not isinstance(raw, str):
                raise ValidationError("tags must be strings")
            tag = raw.strip().casefold()
            if tag and tag not in seen:
                seen.add(tag)
                cleaned.append(tag)
        return tuple(cleaned)

    @staticmethod
    def _resolve_day(value: date | None) -> date:
        if value is None:
            raise ValidationError("date must not be None")
        if isinstance(value, datetime) or not isinstance(value, date):
            raise ValidationError("date must be a date object")
        return value

    def add(
        self,
        book_id: str,
        title: str,
        author: str,
        year: str | int,
        tags: tuple[str, ...] | list[str] = (),
    ) -> Book:
        if not isinstance(book_id, str) or not book_id.strip():
            raise ValidationError("book_id must be non-empty")
        if not isinstance(title, str) or not title.strip():
            raise ValidationError("title must be non-empty")
        if not isinstance(author, str) or not author.strip():
            raise ValidationError("author must be non-empty")
        parsed_year = parse_year(year)
        key = book_id.strip()
        if key in self._books:
            raise DuplicateBook(f"book already exists: {key}")
        book = Book(
            book_id=key,
            title=title.strip(),
            author=author.strip(),
            year=parsed_year,
            tags=self._clean_tags(tags),
        )
        self._books[key] = book
        self._save()
        return book

    def get(self, book_id: str) -> Book:
        key = str(book_id).strip()
        try:
            return self._books[key]
        except KeyError as exc:
            raise BookNotFound(f"book not found: {key}") from exc

    def remove(self, book_id: str) -> Book:
        book = self.get(book_id)
        del self._books[book.book_id]
        self._save()
        return book

    def checkout(self, book_id: str, borrower: str, days: int = 14) -> Book:
        """Lend a book for a positive number of days from the library clock."""
        if not isinstance(borrower, str) or not borrower.strip():
            raise ValidationError("borrower must be non-empty")
        if isinstance(days, bool) or not isinstance(days, int) or days <= 0:
            raise ValidationError("days must be a positive integer")
        book = self.get(book_id)
        if book.loan is not None:
            raise ValidationError(f"book is already checked out: {book.book_id}")
        today = self._resolve_day(self.clock())
        loan = Loan(
            borrower=borrower.strip(),
            checked_out=today,
            due_date=today + timedelta(days=days),
        )
        updated = replace(book, loan=loan)
        self._books[book.book_id] = updated
        self._save()
        return updated

    def return_book(self, book_id: str) -> Book:
        """Return a loaned book to available status and persist the change."""
        book = self.get(book_id)
        if book.loan is None:
            raise ValidationError(f"book is not checked out: {book.book_id}")
        updated = replace(book, loan=None)
        self._books[book.book_id] = updated
        self._save()
        return updated

    def overdue(self, as_of: date | None = None) -> list[Book]:
        """Return loaned books due strictly before as_of, by due date then id."""
        day = self._resolve_day(self.clock() if as_of is None else as_of)
        found = [
            book
            for book in self._books.values()
            if book.loan is not None and book.loan.due_date < day
        ]
        found.sort(key=lambda book: (book.loan.due_date, book.book_id))  # type: ignore[union-attr]
        return found

    def list(
        self,
        tag: str | None = None,
        *,
        available: bool | None = None,
        borrower: str | None = None,
        overdue: bool | None = None,
        as_of: date | None = None,
    ) -> list[Book]:
        """Return books sorted by id after applying all supplied filters."""
        if available is not None and not isinstance(available, bool):
            raise ValidationError("available must be a boolean")
        if overdue is not None and not isinstance(overdue, bool):
            raise ValidationError("overdue must be a boolean")
        day = self._resolve_day(self.clock() if as_of is None else as_of)
        borrower_key: str | None = None
        if borrower is not None:
            if not isinstance(borrower, str) or not borrower.strip():
                raise ValidationError("borrower must be non-empty")
            borrower_key = borrower.strip().casefold()

        books = sorted(self._books.values(), key=lambda item: item.book_id)
        if tag is not None:
            needle = tag.strip().casefold()
            if not needle:
                raise ValidationError("tag must not be empty")
            books = [book for book in books if needle in book.tags]
        if available is not None:
            books = [book for book in books if (book.loan is None) is available]
        if borrower_key is not None:
            books = [
                book
                for book in books
                if book.loan is not None
                and book.loan.borrower.casefold() == borrower_key
            ]
        if overdue is not None:
            books = [
                book
                for book in books
                if (
                    book.loan is not None and book.loan.due_date < day
                )
                is overdue
            ]
        return books
