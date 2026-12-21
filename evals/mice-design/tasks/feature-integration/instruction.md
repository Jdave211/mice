# Add lending workflows to `shelflog`

Extend the `shelflog` package and CLI with checkout tracking while preserving the existing catalog and command behavior. Implement the feature in the production package; do not modify the existing files under `tests/` or `data/catalog.json`, and use only the Python 3 standard library.

## Models and persistence

- Add a frozen `Loan` dataclass with `borrower: str`, `checked_out: date`, and `due_date: date`. It must provide `Loan.to_dict()` and `Loan.from_dict()` with ISO `YYYY-MM-DD` date strings and reject malformed or empty data with `ValidationError`.
- Add an optional `loan: Loan | None = None` field to `Book`. `Book.to_dict()` must keep the existing fields and include `"loan"` as either `null` or an object with `borrower`, `checked_out`, and `due_date`. `Book.from_dict()` must load catalogs where `loan` is absent or `null`, as well as valid loan objects.
- Keep the catalog file at `"version": 1`. Existing version 1 files without loan fields must keep loading, and saving must persist loan state under each book's optional `loan` key.

## `Library` API

- Extend `Library(path, clock=date.today)` so `clock` is an optional zero-argument callable returning a `date`.
- `checkout(book_id, borrower, days=14) -> Book` trims the borrower, requires a non-empty borrower and a positive integer `days` (reject booleans), rejects a missing book with `BookNotFound`, and rejects an already loaned book with `ValidationError`. The loan's `checked_out` date is `clock()` and its `due_date` is that date plus `days`. Persist immediately and return the updated `Book`.
- `return_book(book_id) -> Book` clears the loan on a currently loaned book, persists immediately, and returns the updated `Book`. A missing book raises `BookNotFound`; a book that is not loaned raises `ValidationError`.
- `overdue(as_of=None) -> list[Book]` returns loaned books whose `due_date` is strictly before the evaluation date (`as_of`, or `clock()` when omitted), sorted by due date ascending and then book id ascending.
- Preserve `list(tag=None)` and extend it with keyword-only filters `available=None`, `borrower=None`, `overdue=None`, and `as_of=None`. Filters combine with AND and results stay sorted by book id:
  - `available=True` keeps unloaned books; `available=False` keeps loaned books.
  - `borrower` is trimmed, must be non-empty, and matches the current borrower case-insensitively.
  - `overdue=True` keeps books due strictly before `as_of` (default `clock()`); `overdue=False` excludes them, including available books.
  - Existing tag filtering remains case-insensitive. Invalid filter values raise `ValidationError`.

## Formatting and CLI

- `format_table(books, as_of=None)` keeps the existing columns and appends a `STATUS` column. Status text is `available`, `due YYYY-MM-DD` for a checked-out book not yet overdue, or `overdue YYYY-MM-DD` when `due_date < as_of`. An empty list still renders `No books.\n`.
- `format_json(books, as_of=None)` returns a pretty-printed JSON array whose objects keep all `Book.to_dict()` fields and add a `status` value of `available`, `checked_out`, or `overdue`. A book is overdue only when `due_date < as_of`; a book due on `as_of` is `checked_out`. `as_of=None` means today's date.
- Add CLI commands `checkout BOOK_ID --borrower NAME [--days N]` (default 14 days), `return BOOK_ID`, and `overdue [--format table|json] [--as-of YYYY-MM-DD]`.
- Extend `list` with `--available` and `--loaned` (mutually exclusive), `--borrower NAME`, `--overdue`, and `--as-of YYYY-MM-DD`.
- Accept only strict `YYYY-MM-DD` dates for `--as-of`. Keep expected failures on stderr with exit code 2, including invalid dates, invalid checkout/return operations, and combining `--available` with `--loaned`. Existing `add`, `list`, and `remove` behavior and output formats must remain compatible.
