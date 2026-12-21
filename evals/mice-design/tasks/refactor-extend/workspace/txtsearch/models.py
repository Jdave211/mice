"""Data types and exceptions for txtsearch."""

from __future__ import annotations

from dataclasses import dataclass


class SearchError(Exception):
    """Base class for expected txtsearch failures."""


class DocumentNotFound(SearchError):
    """Raised when a document id is not present in the index."""


class DuplicateDocument(SearchError):
    """Raised when adding an id that is already indexed."""


class StoreError(SearchError):
    """Raised when a persisted index cannot be read or validated."""


@dataclass(frozen=True)
class Document:
    doc_id: str
    title: str
    text: str

    def to_dict(self) -> dict[str, str]:
        return {"doc_id": self.doc_id, "title": self.title, "text": self.text}

    @classmethod
    def from_dict(cls, data: object) -> "Document":
        if not isinstance(data, dict):
            raise StoreError("document entry must be a JSON object")
        doc_id = data.get("doc_id")
        title = data.get("title")
        text = data.get("text")
        if not isinstance(doc_id, str) or not doc_id.strip():
            raise StoreError("document doc_id must be a non-empty string")
        if not isinstance(title, str) or not title.strip():
            raise StoreError("document title must be a non-empty string")
        if not isinstance(text, str):
            raise StoreError("document text must be a string")
        return cls(doc_id=doc_id.strip(), title=title.strip(), text=text)


@dataclass(frozen=True)
class Hit:
    doc_id: str
    title: str
    score: int
