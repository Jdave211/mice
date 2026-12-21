# Refactor `txtsearch` to an incremental inverted index

Replace the full-scan behavior of `SearchIndex` with an incrementally maintained inverted index while preserving existing search results and persistence compatibility. Implement the changes in the production package; do not modify the existing files under `tests/` or `data/sample_index.json`, and use only the Python 3 standard library.

## Index API and behavior

- Keep `add`, `remove`, `get`, `list`, duplicate/missing errors, tokenization, exact token-AND search, ranking, and limit validation working as before. Maintain the index incrementally on every mutation; search must not retokenize documents.
- Add `upsert(document) -> bool`. It inserts a new document and returns `False`, or replaces an existing document and returns `True`. Replacement must remove old postings and term frequencies before indexing the new title and text. `add` must still reject an existing id.
- Add `postings(term) -> tuple[str, ...]` returning sorted document ids containing that exact token. Accept one token with optional surrounding whitespace and case-insensitive casing. Raise `ValueError` for a non-string, empty input, multiple tokens, or extra non-token characters such as `alpha!`.
- Add `stats() -> dict[str, int]` with exactly the keys `documents`, `terms`, and `postings`: total documents, distinct terms present in at least one document, and distinct `(term, document)` pairs. Terms with no remaining documents must disappear.
- Extend `search(query, limit=None, *, prefix=False)`. With `prefix=False`, preserve exact behavior. With `prefix=True`, each distinct query term matches every indexed term that starts with it. A document must match every query term; its score is the sum, over each query term, of the occurrence counts of all indexed terms matching that query term. If query terms have overlapping prefixes their matches are counted for each query term. Use the existing descending-score then ascending-id ordering and the existing `limit` behavior. Empty queries still return no hits.

## Persistence migration

- `save_index` must always write `"version": 2` with `version`, `documents` (sorted by id), and `term_frequencies`. `term_frequencies` maps every indexed term to an object mapping document ids to positive occurrence counts of that token in `title + " " + text`.
- `load_index` must still return an empty index for a missing file, load version 1 files by rebuilding the index, and load version 2 files by restoring documents and validating that the stored `term_frequencies` exactly matches the frequencies computed from the documents. Missing, extra, or wrong counts must raise `StoreError`. Corrupt JSON, unsupported versions, invalid documents, and malformed fields continue to raise `StoreError`.

## CLI

- Add `upsert DOC_ID TITLE TEXT`, printing `added <doc_id>` or `updated <doc_id>` and saving version 2.
- Add `stats`, printing a single JSON object with the `stats()` keys.
- Add `--prefix` to `search`.
- Existing `add`, `remove`, `list`, and `search` outputs and error exit codes must remain compatible. All mutating commands must save the version 2 file.
