"""Catalog data types and error hierarchy."""

from __future__ import annotations

from dataclasses import dataclass


class ShelflogError(Exception):
    """Base class for expected user-facing shelflog failures."""


class ValidationError(ShelflogError):
    """Raised when user input or stored data is invalid."""


class DuplicateBook(ShelflogError):
    """Raised when adding a book whose id already exists."""


class BookNotFound(ShelflogError):
    """Raised when a requested book id is not in the catalog."""


@dataclass(frozen=True)
class Book:
    book_id: str
    title: str
    author: str
    year: int
    tags: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, object]:
        return {
            "book_id": self.book_id,
            "title": self.title,
            "author": self.author,
            "year": self.year,
            "tags": list(self.tags),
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
        return cls(
            book_id=book_id.strip(),
            title=title.strip(),
            author=author.strip(),
            year=year,
            tags=tuple(tags),
        )
