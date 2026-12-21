# logslice

`logslice` is a small Python standard-library tool for filtering and summarizing
JSON-lines application logs.

```sh
python3 -m logslice data/sample.jsonl --min-level WARNING --contains disk --format json
```

Each non-blank input line is a JSON object. `timestamp` is ISO-8601 (a trailing
`Z` or numeric UTC offset is converted to UTC; a timestamp without an offset is
treated as UTC). `level` is one of `DEBUG`, `INFO`, `WARNING`, `ERROR`, or
`CRITICAL`; `service` is required and non-empty; `message` defaults to empty;
`duration` accepts `ms`, `s`, or `m` and defaults to `0ms`. Blank lines are
ignored. Malformed lines are reported on stderr with their line number while
valid lines are still processed.

Filters combine with AND and preserve input order:

- `--min-level LEVEL` keeps that level and more severe levels.
- `--min-duration DURATION` keeps records whose duration is at least the value.
- `--contains TEXT` matches a case-insensitive substring of `message`.
- `--limit N` keeps at most the first N records after the other filters.

Output formats are `table` (default), `json`, and `csv`. CSV uses a header row
and standard CSV quoting. Summary percentiles use the nearest-rank method over
the sorted sample (percentile 0 is the minimum, 100 is the maximum). Exit codes
are 0 for a clean run, 1 when malformed lines were skipped, and 2 for usage,
I/O, or option errors.

Run the test suite with:

```sh
python3 -m unittest discover -s tests -v
```
