"""Persistent in-memory library catalog backed by a JSON file."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from .models import (
    Book,
    BookNotFound,
    DuplicateBook,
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

    def list(self, tag: str | None = None) -> list[Book]:
        """Return books sorted by id, optionally filtered by one tag."""
        books = sorted(self._books.values(), key=lambda item: item.book_id)
        if tag is not None:
            needle = tag.strip().casefold()
            if not needle:
                raise ValidationError("tag must not be empty")
            books = [book for book in books if needle in book.tags]
        return books
