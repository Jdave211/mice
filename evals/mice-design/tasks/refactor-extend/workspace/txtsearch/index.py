"""In-memory document index and ranked AND search."""

from __future__ import annotations

from collections import Counter

from .models import Document, DocumentNotFound, DuplicateDocument, Hit
from .tokenize import tokenize


class SearchIndex:
    """Store documents and answer token-AND queries.

    Matching is case-insensitive. Every distinct tokenized query term must
    occur at least once in the document title or text. The score is the total
    number of occurrences of those query terms. Results sort by descending
    score, then ascending document id.
    """

    def __init__(self) -> None:
        self._documents: dict[str, Document] = {}

    def add(self, document: Document) -> None:
        """Add a document, rejecting an existing id with DuplicateDocument."""
        doc_id = document.doc_id
        if doc_id in self._documents:
            raise DuplicateDocument(f"document already exists: {doc_id}")
        self._documents[doc_id] = document

    def remove(self, doc_id: str) -> Document:
        """Remove and return a document, or raise DocumentNotFound."""
        try:
            return self._documents.pop(doc_id)
        except KeyError as exc:
            raise DocumentNotFound(f"document not found: {doc_id}") from exc

    def get(self, doc_id: str) -> Document:
        """Return a stored document, or raise DocumentNotFound."""
        try:
            return self._documents[doc_id]
        except KeyError as exc:
            raise DocumentNotFound(f"document not found: {doc_id}") from exc

    def list(self) -> list[Document]:
        """Return all documents sorted by document id."""
        return [self._documents[key] for key in sorted(self._documents)]

    def search(self, query: str, limit: int | None = None) -> list[Hit]:
        """Return ranked hits for documents containing every query term."""
        if limit is not None and limit < 0:
            raise ValueError("limit must be non-negative")
        terms = tuple(dict.fromkeys(tokenize(query)))
        if not terms:
            return []
        hits: list[Hit] = []
        for document in self._documents.values():
            counts = Counter(tokenize(document.title + " " + document.text))
            if all(counts[term] > 0 for term in terms):
                score = sum(counts[term] for term in terms)
                hits.append(Hit(document.doc_id, document.title, score))
        hits.sort(key=lambda hit: (-hit.score, hit.doc_id))
        return hits if limit is None else hits[:limit]
