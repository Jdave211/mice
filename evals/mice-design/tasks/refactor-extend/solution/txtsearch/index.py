"""Incrementally maintained inverted index and ranked AND search."""

from __future__ import annotations

from collections import Counter

from .models import Document, DocumentNotFound, DuplicateDocument, Hit
from .tokenize import tokenize


class SearchIndex:
    """Store documents and answer token-AND queries using an inverted index.

    Matching is case-insensitive. Every distinct tokenized query term must
    occur at least once in the document title or text. The score is the total
    number of occurrences of those query terms. With ``prefix=True`` each
    query term instead matches every indexed token that starts with it. Results
    sort by descending score, then ascending document id.
    """

    def __init__(self) -> None:
        self._documents: dict[str, Document] = {}
        self._doc_terms: dict[str, Counter[str]] = {}
        self._postings: dict[str, dict[str, int]] = {}

    def _add_postings(self, doc_id: str, counts: Counter[str]) -> None:
        self._doc_terms[doc_id] = counts
        for term, count in counts.items():
            self._postings.setdefault(term, {})[doc_id] = count

    def _remove_postings(self, doc_id: str) -> None:
        counts = self._doc_terms.pop(doc_id)
        for term in counts:
            documents = self._postings[term]
            documents.pop(doc_id, None)
            if not documents:
                del self._postings[term]

    @staticmethod
    def _counts(document: Document) -> Counter[str]:
        return Counter(tokenize(document.title + " " + document.text))

    def add(self, document: Document) -> None:
        """Add a document, rejecting an existing id with DuplicateDocument."""
        doc_id = document.doc_id
        if doc_id in self._documents:
            raise DuplicateDocument(f"document already exists: {doc_id}")
        self._documents[doc_id] = document
        self._add_postings(doc_id, self._counts(document))

    def upsert(self, document: Document) -> bool:
        """Insert or replace a document; return True when an old entry was replaced."""
        doc_id = document.doc_id
        counts = self._counts(document)
        replaced = doc_id in self._documents
        if replaced:
            self._remove_postings(doc_id)
        self._documents[doc_id] = document
        self._add_postings(doc_id, counts)
        return replaced

    def remove(self, doc_id: str) -> Document:
        """Remove and return a document, or raise DocumentNotFound."""
        try:
            document = self._documents[doc_id]
        except KeyError as exc:
            raise DocumentNotFound(f"document not found: {doc_id}") from exc
        self._remove_postings(doc_id)
        del self._documents[doc_id]
        return document

    def get(self, doc_id: str) -> Document:
        """Return a stored document, or raise DocumentNotFound."""
        try:
            return self._documents[doc_id]
        except KeyError as exc:
            raise DocumentNotFound(f"document not found: {doc_id}") from exc

    def list(self) -> list[Document]:
        """Return all documents sorted by document id."""
        return [self._documents[key] for key in sorted(self._documents)]

    def postings(self, term: str) -> tuple[str, ...]:
        """Return sorted document ids containing one exact token."""
        if not isinstance(term, str):
            raise ValueError("term must be a string")
        stripped = term.strip()
        tokens = tokenize(stripped)
        if len(tokens) != 1 or tokens[0] != stripped.casefold():
            raise ValueError(f"term must be a single token: {term!r}")
        return tuple(sorted(self._postings.get(tokens[0], {})))

    def stats(self) -> dict[str, int]:
        """Return document count, distinct term count, and posting-pair count."""
        return {
            "documents": len(self._documents),
            "terms": len(self._postings),
            "postings": sum(len(documents) for documents in self._postings.values()),
        }

    def term_frequencies(self) -> dict[str, dict[str, int]]:
        """Return a sorted term -> {doc_id: count} snapshot of the index."""
        return {
            term: {doc_id: self._postings[term][doc_id] for doc_id in sorted(self._postings[term])}
            for term in sorted(self._postings)
        }

    def search(self, query: str, limit: int | None = None, *, prefix: bool = False) -> list[Hit]:
        """Return ranked hits for documents containing every query term."""
        if limit is not None and limit < 0:
            raise ValueError("limit must be non-negative")
        terms = tuple(dict.fromkeys(tokenize(query)))
        if not terms:
            return []
        hits: list[Hit] = []
        if not prefix:
            first = self._postings.get(terms[0], {})
            for doc_id, first_count in first.items():
                score = first_count
                for term in terms[1:]:
                    occurrences = self._postings.get(term, {}).get(doc_id)
                    if occurrences is None:
                        break
                    score += occurrences
                else:
                    hits.append(Hit(doc_id, self._documents[doc_id].title, score))
        else:
            match_maps: list[dict[str, int]] = []
            for query_term in terms:
                scores: dict[str, int] = {}
                for indexed_term in sorted(self._postings):
                    if not indexed_term.startswith(query_term):
                        continue
                    for doc_id, count in self._postings[indexed_term].items():
                        scores[doc_id] = scores.get(doc_id, 0) + count
                if not scores:
                    return []
                match_maps.append(scores)
            smallest = min(match_maps, key=len)
            for doc_id in smallest:
                total = 0
                for scores in match_maps:
                    count = scores.get(doc_id)
                    if count is None:
                        break
                    total += count
                else:
                    hits.append(Hit(doc_id, self._documents[doc_id].title, total))
        hits.sort(key=lambda hit: (-hit.score, hit.doc_id))
        return hits if limit is None else hits[:limit]
