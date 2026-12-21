# txtsearch

`txtsearch` is a Python standard-library package and CLI for storing text
documents and searching them with token-AND queries.

```sh
python3 -m txtsearch --store data/sample_index.json list
python3 -m txtsearch --store data/sample_index.json search "engine guide"
```

## Behavior

- `tokenize` folds case and extracts ASCII alphanumeric runs.
- `SearchIndex.search(query, limit=None)` tokenizes the query, deduplicates
  query terms, and returns `Hit` values for documents containing every term.
  The score is the sum of each query term's occurrences in the document's
  title and text combined. Hits sort by descending score then ascending id.
  A non-negative `limit` truncates the ranked results; negative limits raise
  `ValueError`. Empty queries return no hits.
- `save_index` writes a version 1 JSON object containing `version` and a sorted
  `documents` array. `load_index` returns an empty index for an absent file and
  raises `StoreError` for corrupt, unsupported, or invalid files.
- The CLI supports `add DOC_ID TITLE TEXT`, `remove DOC_ID`, `list`, and
  `search QUERY [--limit N]`. Search lines are `doc_id<TAB>score<TAB>title`.
  Expected failures print `txtsearch: ...` on stderr and exit with status 2.

Run the test suite with:

```sh
python3 -m unittest discover -s tests -v
```
