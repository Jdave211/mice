# Fix the failing `logslice` behaviors

The `logslice` repository has a failing test suite:

```sh
python3 -m unittest discover -s tests -v
```

Diagnose the bugs from the tests and the behavior described in `README.md`, then fix them in the production package so the full suite passes. The failures cover timestamp handling, record filtering, percentile calculation, CSV rendering, and CLI exit status.

Keep behavior that already works unchanged. Do not modify anything under `tests/` or `data/`, and use only the Python 3 standard library.
