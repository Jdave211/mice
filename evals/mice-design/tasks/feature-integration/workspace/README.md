# shelflog

`shelflog` is a small standard-library Python package and CLI for maintaining a
personal book catalog in a JSON file.

```sh
python3 -m shelflog --db data/catalog.json list
python3 -m shelflog --db data/catalog.json --help
```

## Layout

- `shelflog/models.py` defines `Book` and the `ShelflogError` exception family.
- `shelflog/parser.py` normalizes comma-separated tags and validates years.
- `shelflog/store.py` provides `Library`, which loads and atomically saves the
  version 1 catalog (`{ "version": 1, "books": [...] }`).
- `shelflog/formatter.py` renders listings as aligned text tables or JSON.
- `shelflog/cli.py` implements `add`, `list`, and `remove`. Expected failures
  print `shelflog: ...` on stderr and exit with status 2.

Existing catalogs without extra per-book fields remain valid inputs. Run the
test suite with:

```sh
python3 -m unittest discover -s tests -v
```
