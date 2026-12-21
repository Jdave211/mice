# expenseguard

`expenseguard` is a Python standard-library package and CLI that checks employee
expense CSV exports against reimbursement policy and prints a summary report.

```sh
python3 -m expenseguard data/sample.csv
```

## Layout

- `expenseguard/models.py` defines `Expense`, `Finding`, and error types.
- `expenseguard/parser.py` parses the required CSV columns
  `expense_id,employee,merchant,category,amount,occurred_on,receipt`.
  Amounts accept `$`, commas, decimals up to two places, and parentheses for
  negatives. Dates are strict `YYYY-MM-DD`. Invalid rows are collected with
  their CSV line number; file-level problems raise `ParseError`.
- `expenseguard/policy.py` applies category limits and requires a receipt for
  amounts at or above `receipt_threshold_cents` (default 2500 cents).
- `expenseguard/service.py` validates and stores accepted expenses in order,
  rejecting duplicate expense ids and non-positive amounts.
- `expenseguard/report.py` renders the text summary and findings.
- `expenseguard/cli.py` prints reports on stdout, diagnostics on stderr, and
  returns exit code 2 for input or validation failures.

Run the tests with:

```sh
python3 -m unittest discover -s tests -v
```
